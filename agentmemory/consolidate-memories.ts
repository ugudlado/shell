#!/usr/bin/env bun
/**
 * Consolidate claude-mem observations → distilled semantic memories in agentmemory.
 *
 * Why external: agentmemory 0.9.28's mem::consolidate does a full kv scan that
 * blocks the worker event loop at our store size (43k obs) → engine kills the
 * invocation ("Invocation stopped"). So we distill outside the engine, LLM via
 * opencode-go (OpenAI-compatible), and write results through the same paced
 * /agentmemory/remember path the import uses.
 *
 * Usage:
 *   bun consolidate-memories.ts --project backlog --max-obs 300
 *   bun consolidate-memories.ts --project buzz --max-obs 300
 *   bun consolidate-memories.ts --project backlog --from-id 9000   # older history
 */
import { Database } from "bun:sqlite";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
function flag(name: string, fallback: string): string {
	const i = args.indexOf(name);
	return i >= 0 && args[i + 1] ? args[i + 1]! : fallback;
}

const project = flag("--project", "backlog");
const maxObs = Number(flag("--max-obs", "300"));
const groupSize = Number(flag("--group-size", "25"));
const delayMs = Number(flag("--delay-ms", "150"));
const dbPath = flag("--db", join(homedir(), ".claude-mem", "claude-mem.db"));
const baseUrl = (process.env.AGENTMEMORY_URL ?? "http://localhost:3111").replace(/\/$/, "");
const checkpointPath = join(homedir(), ".agentmemory", "checkpoints", `consolidate-${project}.json`);

// LLM config from ~/.agentmemory/.env (same source the daemon uses)
const envFile = join(homedir(), ".agentmemory", ".env");
const env: Record<string, string> = {};
if (existsSync(envFile)) {
	for (const line of readFileSync(envFile, "utf8").split("\n")) {
		const eq = line.indexOf("=");
		if (eq > 0 && !line.trim().startsWith("#")) env[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
	}
}
const llmUrl = `${(env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, "")}/chat/completions`;
const llmKey = env.OPENAI_API_KEY ?? process.env.OPENAI_API_KEY ?? "";
const llmModel = env.OPENAI_MODEL ?? "deepseek-v4-flash";
if (!llmKey) {
	console.error("no OPENAI_API_KEY in ~/.agentmemory/.env");
	process.exit(1);
}

type Obs = {
	id: number;
	title: string;
	subtitle: string | null;
	narrative: string | null;
	facts: string | null;
	concepts: string | null;
};

const db = new Database(dbPath, { readonly: true });
const cp: { lastId: number; okMemories: number; failMemories: number } = existsSync(checkpointPath)
	? JSON.parse(readFileSync(checkpointPath, "utf8"))
	: { lastId: 0, okMemories: 0, failMemories: 0 };

// First run: start from (head - maxObs)-ish so newest history is consolidated first.
const head = (db.query(`SELECT MAX(id) as m FROM observations WHERE project = ?`).get(project) as { m: number }).m ?? 0;
const fromId = Number(flag("--from-id", String(cp.lastId || Math.max(0, head - maxObs * 3))));

const rows = db
	.query(
		`SELECT id, title, subtitle, narrative, facts, concepts FROM observations
		 WHERE project = ? AND id > ? AND title IS NOT NULL AND title != ''
		 ORDER BY id ASC LIMIT ?`,
	)
	.all(project, fromId, maxObs) as Obs[];

console.log(`project=${project} fromId=${fromId} head=${head} rows=${rows.length} model=${llmModel}`);
if (!rows.length) process.exit(0);

async function waitHealthy(maxSeconds = 90): Promise<boolean> {
	for (let i = 0; i < maxSeconds; i++) {
		try {
			if ((await fetch(`${baseUrl}/agentmemory/health`)).ok) return true;
		} catch {}
		await Bun.sleep(1000);
	}
	return false;
}

async function distill(group: Obs[]): Promise<Array<{ title: string; summary: string; concepts: string[] }>> {
	const input = group
		.map((o) => `- [${o.id}] ${o.title}${o.subtitle ? ` — ${o.subtitle}` : ""}\n  ${(o.narrative ?? o.facts ?? "").slice(0, 500)}`)
		.join("\n");
	const res = await fetch(llmUrl, {
		method: "POST",
		headers: { "Content-Type": "application/json", Authorization: `Bearer ${llmKey}` },
		body: JSON.stringify({
			model: llmModel,
			messages: [
				{
					role: "system",
					content:
						"You consolidate raw coding-session observations into durable semantic memories. Output STRICT JSON: an array of 2-6 objects {\"title\": string, \"summary\": string (2-3 sentences, plain prose, includes the WHY), \"concepts\": string[] (3-6 lowercase tags), \"type\": one of \"pattern\"|\"architecture\"|\"workflow\"|\"preference\"|\"bug\"|\"fact\"}. Merge duplicates; drop trivia; keep decisions, gotchas, architecture facts, and how-things-work knowledge. Write titles a future paraphrased search should match.",
				},
				{ role: "user", content: `Project: ${project}\nObservations:\n${input}` },
			],
			temperature: 0.2,
		}),
	});
	if (!res.ok) throw new Error(`llm ${res.status}: ${(await res.text()).slice(0, 200)}`);
	const data = (await res.json()) as { choices: Array<{ message: { content: string } }> };
	const text = data.choices[0]?.message.content ?? "[]";
	const jsonMatch = text.match(/\[[\s\S]*\]/);
	return JSON.parse(jsonMatch ? jsonMatch[0] : text);
}

// Rate-limit resilience: 500s and truncated-JSON responses from the gateway are
// transient — retry with exponential backoff before declaring the group failed.
async function distillWithRetry(group: Obs[]): Promise<Array<{ title: string; summary: string; concepts: string[] }>> {
	let lastErr: unknown;
	for (let attempt = 0; attempt < 4; attempt++) {
		try {
			return await distill(group);
		} catch (e) {
			lastErr = e;
			await Bun.sleep(2000 * 2 ** attempt);
		}
	}
	throw lastErr;
}

async function remember(content: string, concepts: string[], type = "fact"): Promise<boolean> {
	for (let attempt = 0; attempt < 5; attempt++) {
		try {
			const res = await fetch(`${baseUrl}/agentmemory/remember`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ content, project, type, concepts: [...new Set(["consolidated", project, ...concepts])] }),
			});
			if (res.ok) return true;
			if (![404, 502, 503].includes(res.status)) return false;
		} catch {}
		await waitHealthy(90);
		await Bun.sleep(800);
	}
	return false;
}

if (!(await waitHealthy(30))) {
	console.error("agentmemory unhealthy");
	process.exit(1);
}

const concurrency = Number(flag("--concurrency", "2"));
const groups: Obs[][] = [];
for (let i = 0; i < rows.length; i += groupSize) groups.push(rows.slice(i, i + groupSize));

// Distill `concurrency` groups' LLM calls in parallel; keep remember writes serial
// (paced) and only advance the checkpoint past a contiguous prefix of successes.
for (let i = 0; i < groups.length; i += concurrency) {
	const batch = groups.slice(i, i + concurrency);
	const distilled = await Promise.all(
		batch.map((g) =>
			distillWithRetry(g).catch((e) => {
				console.error(`group at obs ${g[0]!.id} failed: ${e}`);
				return null;
			}),
		),
	);
	for (let j = 0; j < batch.length; j++) {
		const memories = distilled[j];
		if (!memories) continue;
		for (const m of memories) {
			const ok = await remember(`${m.title}\n${m.summary}`, m.concepts ?? [], (m as any).type);
			ok ? cp.okMemories++ : cp.failMemories++;
			await Bun.sleep(delayMs);
		}
		// checkpoint only advances past contiguous successes from the start of the batch
		if (distilled.slice(0, j + 1).every((d) => d !== null)) {
			cp.lastId = batch[j]![batch[j]!.length - 1]!.id;
			writeFileSync(checkpointPath, JSON.stringify(cp, null, 2));
		}
		console.log(
			`group ${i + j + 1}/${groups.length}: obs ${batch[j]![0]!.id}.. → ${memories.length} memories (ok=${cp.okMemories} fail=${cp.failMemories})`,
		);
	}
}
console.log(`done: lastId=${cp.lastId} ok=${cp.okMemories} fail=${cp.failMemories}`);
