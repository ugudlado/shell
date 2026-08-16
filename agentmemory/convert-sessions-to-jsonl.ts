#!/usr/bin/env bun
/**
 * Convert Codex (~/.codex/sessions) and Cursor (~/.cursor/chats) histories into
 * Claude-Code-shaped JSONL that `agentmemory import-jsonl` can parse
 * (lines: {type, message:{role,content}, timestamp, sessionId, cwd}).
 *
 * Usage:
 *   bun convert-sessions-to-jsonl.ts codex  <outdir>
 *   bun convert-sessions-to-jsonl.ts cursor <outdir>
 */
import { Database } from "bun:sqlite";
import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const [source, outdir] = process.argv.slice(2);
if (!source || !outdir) {
	console.error("usage: convert-sessions-to-jsonl.ts codex|cursor <outdir>");
	process.exit(1);
}
mkdirSync(outdir, { recursive: true });

function line(type: "user" | "assistant", text: string, ts: string, sessionId: string, cwd: string): string {
	return JSON.stringify({ type, message: { role: type, content: text }, timestamp: ts, sessionId, cwd });
}

let files = 0;
let msgs = 0;

if (source === "codex") {
	const glob = new Bun.Glob("**/*.jsonl");
	const root = join(homedir(), ".codex", "sessions");
	for (const rel of glob.scanSync(root)) {
		const out: string[] = [];
		let sessionId = "";
		let cwd = "";
		for (const raw of (await Bun.file(join(root, rel)).text()).split("\n")) {
			if (!raw.trim()) continue;
			let e: any;
			try {
				e = JSON.parse(raw);
			} catch {
				continue;
			}
			const ts = e.timestamp ?? new Date().toISOString();
			if (e.type === "session_meta") {
				sessionId = `codex-${e.payload?.id ?? rel}`;
				cwd = e.payload?.cwd ?? "";
			} else if (e.type === "event_msg" && e.payload?.type === "user_message" && e.payload.message) {
				out.push(line("user", e.payload.message, ts, sessionId, cwd));
			} else if (e.type === "event_msg" && e.payload?.type === "agent_message" && e.payload.message) {
				out.push(line("assistant", e.payload.message, ts, sessionId, cwd));
			}
		}
		if (out.length > 0) {
			// Filename must equal sessionId so import-remaining-jsonl.sh can skip
			// already-imported sessions on rerun.
			const name = sessionId ? `${sessionId}.jsonl` : `codex-${rel.replaceAll("/", "-")}`;
			writeFileSync(join(outdir, name), `${out.join("\n")}\n`);
			files++;
			msgs += out.length;
		}
	}
} else if (source === "cursor") {
	const root = join(homedir(), ".cursor", "chats");
	for (const ws of readdirSync(root)) {
		const wsDir = join(root, ws);
		if (!statSync(wsDir).isDirectory()) continue;
		for (const chat of readdirSync(wsDir)) {
			const dbPath = join(wsDir, chat, "store.db");
			const { existsSync } = await import("node:fs");
			if (!existsSync(dbPath)) continue;
			// Copy db+wal+shm first: live WAL DBs fail readonly opens while Cursor runs.
			// Open the copy read-write so SQLite can recover the copied WAL.
			const tmp = join(outdir, ".tmp-store.db");
			let db: Database;
			try {
				const { copyFileSync, rmSync } = await import("node:fs");
				for (const ext of ["", "-wal", "-shm"]) {
					try {
						copyFileSync(dbPath + ext, tmp + ext);
					} catch {
						rmSync(tmp + ext, { force: true });
					}
				}
				db = new Database(tmp);
			} catch {
				continue;
			}
			const ts = new Date(statSync(dbPath).mtimeMs).toISOString();
			const out: string[] = [];
			let cwd = "";
			try {
				const rows = db.query("SELECT data FROM blobs ORDER BY rowid ASC").all() as Array<{ data: Uint8Array }>;
				for (const r of rows) {
					let m: any;
					try {
						m = JSON.parse(new TextDecoder().decode(r.data));
					} catch {
						continue;
					}
					const role = m?.role;
					if (role !== "user" && role !== "assistant") continue;
					const text =
						typeof m.content === "string"
							? m.content
							: Array.isArray(m.content)
								? m.content.map((c: any) => c?.text ?? "").join("\n")
								: "";
					if (!text.trim()) continue;
					if (!cwd) cwd = text.match(/Workspace Path: (\S+)/)?.[1] ?? "";
					out.push(line(role, text.slice(0, 20000), ts, `cursor-${chat}`, cwd));
				}
			} finally {
				db.close();
			}
			if (out.length > 1) {
				writeFileSync(join(outdir, `cursor-${chat}.jsonl`), `${out.join("\n")}\n`);
				files++;
				msgs += out.length;
			}
		}
	}
} else {
	console.error(`unknown source: ${source}`);
	process.exit(1);
}
console.log(`${source}: wrote ${files} files, ${msgs} messages to ${outdir}`);
