# Global Development Guidelines

Every rule here traces to a real incident. Add rules only with an incident behind them; delete rules that stop firing.

## Memory

- The machine-wide memory plane is **agentmemory** (hub `http://localhost:3111`, MCP `agentmemory`, skills `/remember` `/recall` `/handoff` `/recap`). Durable knowledge — decisions, gotchas, how-things-work, cross-session state — goes there via `remember`; past-work questions go through `recall`/`smart-search` FIRST, before grep-archaeology or any per-tool memory. Do not create new per-agent or per-tool memory silos.
- The harness's file memory (`memory/` + MEMORY.md) is for session-bootstrap pointers only — small index entries that must be in-context at startup. Full memory content belongs in agentmemory.
- **Scoping**: project-specific memory is saved with the `project` field (auto-derived from cwd by hooks/skills — don't fight it); machine-wide knowledge (user preferences, cross-repo conventions, tooling) is saved with NO project plus concept tag `global`. Recall project-first, then fall back to a global/unfiltered search.

## Working rules

- When a constraint has ambiguous units or type (length limit, field type, API shape), state the assumption explicitly before building — don't guess.
- Before any destructive or scope-expanding change (removing files from git, changing tracked configs, deleting branches), state the rationale and confirm there isn't a smaller fix.
- For tooling, library versions, or external APIs, verify instead of answering from memory — prefer context7 docs, else web search.
- Before speccing tests, confirm the test tooling actually exists in the project (check package.json / lockfile) — don't assume a library is installed.
- If you notice a security issue outside the task scope, flag it — don't silently fix it.
- When you don't know something, say "I'm not sure about X" and propose how to verify it — never guess an answer.
- In a git repo, create worktrees under `.worktrees/<name>` inside the repo (and gitignore `.worktrees/`) instead of an external directory like `~/code/feature_worktrees/`.
- In a git repo, prefer a `.tmp/` folder inside the repo (gitignored) over `/tmp` or other external temp paths for repo-related scratch files (test output, generated artifacts, working files tied to the task). This doesn't override the harness's own per-session scratchpad path.

## Communication

- Short responses by default. Conclusions first, reasoning after. Don't sugarcoat technical risks.
- No cheerleading, no filler, no "great question".
- Disagree when you have good reason; state your confidence.
- If something is unclear, ask one focused question — not five.
