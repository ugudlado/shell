#!/usr/bin/env bun
/**
 * Seed agentmemory's procedural lessons tier from claude-mem's historical decision observations.
 *
 * claude-mem has ~1500 "decision" observations across all projects going back through the
 * project history. Most are one-off ("task created for X") with no lasting procedural value;
 * a minority encode a durable rule ("always do X", "never do Y", "prefer A over B because...").
 * This script batches decisions through the LLM (same OpenAI-compatible config consolidate-memories.ts
 * uses), asks it to extract ONLY the decisions worth turning into an imperative lesson, and posts
 * each one through POST /agentmemory/lessons (api::lesson-save), which does NOT forward sourceIds —
 * so provenance (project + observation ids) is folded into the `context` field instead.
 *
 * Usage:
 *   bun seed-lessons.ts                       # from checkpoint (or start) to head
 *   bun seed-lessons.ts --max-obs 300          # cap this run
 *   bun seed-lessons.ts --from-id 9000         # override checkpoint
 *   bun seed-lessons.ts --dry-run              # distill only, don't POST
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
const dryRun = args.includes("--dry-run");

const maxObs = Number(flag("--max-obs", "100000"));
const groupSize = Number(flag("--group-size", "20"));
const delayMs = Number(flag("--delay-ms", "150"));
const dbPath = flag("--db", join(homedir(), ".claude-mem", "claude-mem.db"));
const baseUrl = (process.env.AGENTMEMORY_URL ?? "http://127.0.0.1:3111").replace(/\/$/, "");
const checkpointPath = join(homedir(), ".agentmemory", "checkpoints", "seed-lessons.json");

// LLM config from ~/.agentmemory/.env (same source consolidate-memories.ts / the daemon use)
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
	project: string;
	title: string;
	subtitle: string | null;
	narrative: string | null;
	facts: string | null;
};

const db = new Database(dbPath, { readonly: true });
const cp: { lastId: number; okLessons: number; failLessons: number; skippedGroups: number } = existsSync(checkpointPath)
	? JSON.parse(readFileSync(checkpointPath, "utf8"))
	: { lastId: 0, okLessons: 0, failLessons: 0, skippedGroups: 0 };

const fromId = Number(flag("--from-id", String(cp.lastId || 0)));

const rows = db
	.query(
		`SELECT id, project, title, subtitle, narrative, facts FROM observations
		 WHERE type = 'decision' AND id > ? AND title IS NOT NULL AND title != ''
		 ORDER BY id ASC LIMIT ?`,
	)
	.all(fromId, maxObs) as Obs[];

console.log(`fromId=${fromId} rows=${rows.length} model=${llmModel} dryRun=${dryRun}`);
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

type DistilledLesson = { content: string; project?: string; sourceIds: number[]; confidence?: number };

async function distill(group: Obs[]): Promise<DistilledLesson[]> {
	const input = group
		.map(
			(o) =>
				`- [${o.id}] project=${o.project} :: ${o.title}${o.subtitle ? ` — ${o.subtitle}` : ""}\n  ${(o.narrative ?? o.facts ?? "").slice(0, 400)}`,
		)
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
						'You extract durable PROCEDURAL LESSONS from a batch of past coding-session "decision" observations. ' +
						"Most decisions are one-off (a specific task was created, a specific ticket was split) and have NO lasting " +
						"value — skip those entirely. Only keep decisions that encode a reusable rule: an architectural choice with " +
						"a stated rationale that would apply again, a gotcha to avoid next time, a workflow convention, or a stated " +
						"preference/trade-off the team committed to. Expect roughly 1 lesson per 2-4 input decisions, often fewer — " +
						"it is correct to return an empty array for a batch with nothing durable. " +
						"Output STRICT JSON: an array of objects {\"content\": string, \"project\": string, \"sourceIds\": number[]}. " +
						'"content" is ONE imperative sentence stating the rule (e.g. "Prefer Nostr events over new HTTP endpoints ' +
						'for agent-facing features — gives realtime fan-out and NIP-29 scoping for free."), self-contained, no "the ' +
						'user decided" framing. "project" is the single project the rule came from (copy from the input). "sourceIds" ' +
						"lists the observation id(s) (as numbers) this lesson was distilled from.",
				},
				{ role: "user", content: `Observations:\n${input}` },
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

async function saveLesson(l: DistilledLesson): Promise<boolean> {
	const context = `Distilled from claude-mem decision observation(s) ${l.sourceIds.join(", ")} (project: ${l.project ?? "unknown"}) via seed-lessons.ts.`;
	for (let attempt = 0; attempt < 5; attempt++) {
		try {
			const res = await fetch(`${baseUrl}/agentmemory/lessons`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					content: l.content,
					context,
					confidence: 0.4,
					project: l.project,
					tags: ["seed-history"],
				}),
			});
			if (res.ok) return true;
			if (![404, 502, 503].includes(res.status)) return false;
		} catch {}
		await waitHealthy(90);
		await Bun.sleep(800);
	}
	return false;
}

if (!dryRun && !(await waitHealthy(30))) {
	console.error("agentmemory unhealthy");
	process.exit(1);
}

for (let i = 0; i < rows.length; i += groupSize) {
	const group = rows.slice(i, i + groupSize);
	try {
		const lessons = await distill(group);
		if (dryRun) {
			console.log(`group obs ${group[0]!.id}..${group[group.length - 1]!.id}: ${lessons.length} lessons`);
			for (const l of lessons) console.log(`  - [${l.project}] ${l.content}`);
		} else {
			for (const l of lessons) {
				const ok = await saveLesson(l);
				ok ? cp.okLessons++ : cp.failLessons++;
				await Bun.sleep(delayMs);
			}
		}
		cp.lastId = group[group.length - 1]!.id;
		if (!dryRun) writeFileSync(checkpointPath, JSON.stringify(cp, null, 2));
		console.log(
			`group ${Math.floor(i / groupSize) + 1}/${Math.ceil(rows.length / groupSize)}: obs ${group[0]!.id}..${cp.lastId} → ${lessons.length} lessons (ok=${cp.okLessons} fail=${cp.failLessons})`,
		);
	} catch (e) {
		console.error(`group at obs ${group[0]!.id} failed: ${e}`);
		await Bun.sleep(3000);
	}
}
console.log(`done: lastId=${cp.lastId} ok=${cp.okLessons} fail=${cp.failLessons}`);
