#!/usr/bin/env bun
/**
 * Tier C gold-query head-to-head: claude-mem vs agentmemory (same queries).
 *
 * Usage (both servers running):
 *   bun memory-eval-scorecard.ts
 */
const amUrl = (process.env.AGENTMEMORY_URL ?? "http://localhost:3111").replace(/\/$/, "");
const cmPort = process.env.CLAUDE_MEM_WORKER_PORT ?? "37777";
const cmUrl = `http://127.0.0.1:${cmPort}`;

const evalDir = `${process.env.HOME}/code/shell/agentmemory/eval`;
const tasksFile = Bun.file(`${evalDir}/tasks.yaml`);
const repoSet = process.env.EVAL_SET ?? "backlog";

const fallbackQueries = [
	{ q: "task details blocked toggle shadcn", expect: ["blocked", "toggle", "shadcn"] },
	{ q: "database schema migrations kysely", expect: ["migration", "kysely", "schema"] },
	{ q: "MCP task_next claim ready task", expect: ["task_next", "mcp", "claim"] },
	{ q: "AGENTS.md CLAUDE.md symlink instructions", expect: ["agents.md", "claude.md"] },
	{ q: "clipboard copy toast settings", expect: ["clipboard", "copy"] },
	{ q: "EVAL-PROBE-2026-08-09-backlog-memory-matrix", expect: ["eval-probe", "matrix"] },
	// Semantic paraphrase (keyword-weak)
	{ q: "why was the blocked dropdown removed from task detail", expect: ["blocked", "toggle"] },
	{ q: "how do agents claim the next ticket", expect: ["task_next"] },
	{ q: "where do project agent instructions live", expect: ["agents.md"] },
	{ q: "copy button failed silently on settings page", expect: ["clipboard"] },
];

const taskSets = (await tasksFile.exists())
	? (Bun.YAML.parse(await tasksFile.text()) as Record<string, Array<{ q: string; expect: string[] }>>)
	: null;
const queries = taskSets?.[repoSet] ?? fallbackQueries;

type Hit ={ title?: string; text?: string; preview?: string; narrative?: string };

const ECHO_HEADER = /^\s*(Found \d+ result|No results found matching)/;

/**
 * Split a claude-mem MCP text payload into per-result blobs, dropping the query echo.
 * Each result is a `**path**` header line followed by its markdown table (header, separator,
 * data row) up to the next `**path**` header or date section (`### ...`) — group the whole
 * span into one blob so a result's path and row text are graded together.
 */
function splitResults(hit: Hit): string[] {
	const raw = [hit.title, hit.text].filter(Boolean).join("\n");
	const lines = raw.split("\n").filter((l) => !ECHO_HEADER.test(l));
	const groups: string[][] = [];
	for (const line of lines) {
		const trimmed = line.trim();
		if (trimmed.startsWith("**") && /[A-Za-z0-9]/.test(trimmed.replace(/[*\s]/g, ""))) {
			groups.push([line]);
		} else if (groups.length > 0 && trimmed.length > 0 && !trimmed.startsWith("###")) {
			groups[groups.length - 1].push(line);
		}
	}
	return groups.length > 0 ? groups.map((g) => g.join("\n").toLowerCase()) : [raw.toLowerCase()];
}

/**
 * Per-result matching with an N-of-M threshold.
 * A hit requires >=2 expect terms (or all of them, when only one is listed) inside a SINGLE result.
 */
function scoreHits(hits: Hit[], expect: string[]): boolean {
	const need = Math.min(2, expect.length);
	const results = hits.flatMap((h) => splitResults(h));
	const terms = expect.map((e) => e.toLowerCase());
	return results.some((r) => terms.filter((t) => r.includes(t)).length >= need);
}

async function searchClaudeMem(query: string): Promise<{ ms: number; hits: Hit[]; ok: boolean }> {
	const t0 = performance.now();
	try {
		const url = new URL(`${cmUrl}/api/search`);
		url.searchParams.set("query", query);
		url.searchParams.set("limit", "5");
		const res = await fetch(url);
		const ms = performance.now() - t0;
		if (!res.ok) return { ms, hits: [], ok: false };
		const data = (await res.json()) as {
			observations?: Hit[];
			content?: Array<{ type?: string; text?: string }>;
		};
		// Worker API may return MCP-shaped { content: [{ type: "text", text }] }
		if (Array.isArray(data.observations)) {
			return { ms, hits: data.observations, ok: true };
		}
		const text = (data.content ?? []).map((c) => c.text ?? "").join("\n");
		return { ms, hits: text ? [{ title: text, text }] : [], ok: true };
	} catch {
		return { ms: performance.now() - t0, hits: [], ok: false };
	}
}

type AmObservation = {
	title?: string;
	type?: string;
	narrative?: string;
	facts?: string[];
	concepts?: string[];
};

async function searchAgentmemory(query: string): Promise<{ ms: number; hits: Hit[]; ok: boolean }> {
	const t0 = performance.now();
	try {
		// smart-search results are title/type only — thin. Merge in /search (format=full),
		// which returns each result's observation.facts/narrative/concepts, for a richer per-result blob.
		const [smartRes, fullRes] = await Promise.all([
			fetch(`${amUrl}/agentmemory/smart-search`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ query, limit: 5 }),
			}),
			fetch(`${amUrl}/agentmemory/search`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ query, limit: 5 }),
			}),
		]);
		const ms = performance.now() - t0;
		if (!smartRes.ok && !fullRes.ok) return { ms, hits: [], ok: false };

		const smartData = smartRes.ok
			? ((await smartRes.json()) as { results?: Array<{ title?: string; type?: string }> })
			: { results: [] };
		const fullData = fullRes.ok
			? ((await fullRes.json()) as { results?: Array<{ observation?: AmObservation }> })
			: { results: [] };

		const smartHits: Hit[] = (smartData.results ?? []).map((r) => ({ title: r.title, text: r.type }));
		const fullHits: Hit[] = (fullData.results ?? []).map((r) => {
			const obs = r.observation ?? {};
			const text = [obs.narrative, ...(obs.facts ?? []), ...(obs.concepts ?? [])].filter(Boolean).join("\n");
			return { title: obs.title, text };
		});

		return { ms, hits: [...fullHits, ...smartHits], ok: true };
	} catch {
		return { ms: performance.now() - t0, hits: [], ok: false };
	}
}

console.log(`claude-mem: ${cmUrl}`);
console.log(`agentmemory: ${amUrl}`);
console.log("");
console.log("| query | cm_hit@5 | am_hit@5 | cm_ms | am_ms |");
console.log("| --- | --- | --- | --- | --- |");

let cmHits = 0;
let amHits = 0;
let cmOk = 0;
let amOk = 0;

const rows: Array<{ q: string; cmHit: boolean; amHit: boolean; cmMs: number; amMs: number }> = [];
for (const { q, expect } of queries) {
	const [cm, am] = await Promise.all([searchClaudeMem(q), searchAgentmemory(q)]);
	if (cm.ok) cmOk++;
	if (am.ok) amOk++;
	const cmHit = cm.ok && scoreHits(cm.hits, expect);
	const amHit = am.ok && scoreHits(am.hits, expect);
	if (cmHit) cmHits++;
	if (amHit) amHits++;
	rows.push({ q, cmHit, amHit, cmMs: Math.round(cm.ms), amMs: Math.round(am.ms) });
	console.log(
		`| ${q.slice(0, 48)} | ${cm.ok ? (cmHit ? "Y" : "n") : "ERR"} | ${am.ok ? (amHit ? "Y" : "n") : "ERR"} | ${cm.ms.toFixed(0)} | ${am.ms.toFixed(0)} |`,
	);
}

console.log("");
console.log(`claude-mem reachable queries: ${cmOk}/${queries.length}, Hit@5: ${cmHits}/${queries.length}`);
console.log(`agentmemory reachable queries: ${amOk}/${queries.length}, Hit@5: ${amHits}/${queries.length}`);
console.log("");
console.log("Tier B probe (agentmemory must find EVAL-PROBE):");
const probe = await searchAgentmemory("EVAL-PROBE-2026-08-09-backlog-memory-matrix");
console.log(probe.ok && scoreHits(probe.hits, ["eval-probe", "matrix"]) ? "PASS" : "FAIL", probe.hits.slice(0, 2));

// Persist run for trend tracking (gitignored eval/runs/)
const amHealth = await fetch(`${amUrl}/agentmemory/health`)
	.then((r) => r.json() as Promise<{ version?: string }>)
	.catch(() => null);
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const run = {
	at: new Date().toISOString(),
	set: repoSet,
	agentmemoryVersion: amHealth?.version ?? "unknown",
	cmHits,
	amHits,
	total: queries.length,
	rows,
};
await Bun.write(`${evalDir}/runs/${stamp}-${repoSet}.json`, JSON.stringify(run, null, 2));
console.log(`\nrun saved: eval/runs/${stamp}-${repoSet}.json`);
