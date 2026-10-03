# Agent config: repo-local, nothing global (2026-10-04)

## Why
A session in `paperclip-factory` was sending a large fixed overhead with every request: 24 plugins, ~106 skills, 33 agents and 48 MCP servers, most of them unrelated to the repo (e.g. `small-business`'s Shopify/QuickBooks/Gusto connectors, higgsfield, UI kits), plus `~/.claude/CLAUDE.md` and `~/AGENTS.md` at ~80% duplicate text. Overhead is cached (~10% price), but it still fills the window and dilutes attention.

Decision: **every repo is self-sufficient.** Plugins, skills, MCP servers and agent rules are declared inside the repo. Global config keeps only settings that never reach the model (permissions, sandbox, statusline, the Orca and rtk hooks, marketplace registrations).

## What changed

### Global (backup: `~/.claude-backup-2026-10-04/`)
| Item | Before | After |
|---|---|---|
| `enabledPlugins` | 22 on + 3 claude.ai-synced | all `false` (incl. `small-business@synced`, `product-management@synced`, `cowork-plugin-management@synced`) |
| User MCP (`~/.claude.json`) | agentmemory (duplicate of the plugin's), gcloud, mobbin | none |
| `~/.claude/CLAUDE.md` | symlink → `shell/src/claude/CLAUDE.md` | removed (source kept in repo) |
| `~/AGENTS.md` | shared rules, read as an ancestor file by every repo under `~` | removed |
| `~/.claude/skills` | 29 (17 duplicated the agentmemory plugin; `paperclip` was a dangling link) | moved to backup; only `synced` (claude.ai) remains |

### Per repo (all git repos in `~/code`, committed 2026-10-04)
- `.claude/settings.json`: `enabledPlugins` + `extraKnownMarketplaces` (a fresh clone prompts to install)
- `.claude/profiles`: which profiles were applied
- `.mcp.json`: only where a profile needs MCP
- `AGENTS.md`: shared rules in a `<!-- cc-profile:agents -->` block; repo text outside the markers is kept
- `CLAUDE.md`: **removed everywhere.** Claude Code reads `AGENTS.md` natively (verified 2026-10-04), so CLAUDE.md content was merged into AGENTS.md, including the Claude-only `<!-- cc-profile:claude -->` block (Fable rule, harness memory note). Pre-merge backups: `paperclip-factory/.tmp/merge-backup/`.
- `skills-lock.json` (committed): skills install into `.agents/skills/` (Codex, Cursor and ~18 other agents) and are symlinked into `.claude/skills/` for Claude; both are gitignored. Restore: `npx skills experimental_install`.

| Profile | Plugins | Skills | MCP | Repos |
|---|---|---|---|---|
| base | agentmemory, ponytail, context7, security-guidance | find-skills, systematic-debugging | none | all |
| web | typescript-lsp, frontend-design | shadcn, migrate-radix-to-base, modern-web-guidance | none | algoviz, backlog, blog, OpenMausBot, orca, paperlens, typewriter, Vahi, valet, youtubetv, + design repos |
| design | ui-ux-pro-max, diagram-design, playground | lavish, archify | mobbin | designer, lapse, playr, weave |
| gcp | none | none | gcloud | agno, multica, buzz, narada |
| rust | rust-analyzer-lsp | none | none | buzz |
| media | none | higgsfield ×3 | none | narada |
| plugin-dev | plugin-dev, skill-creator, mcp-apps | none | none | careerops, claude-marketplace, hooksmith, wordsmith-plugin, shell |
| review | pr-review-toolkit, code-simplifier, feature-dev | none | none | (none yet, opt-in) |

Generator (`profiles/` + `scripts/cc-profile`) was one-shot and is **deleted** (2026-10-04). A new repo copies its setup from a similar repo (profile table above).

## Measurements
Run `claude -p "/context"` in the repo, or `/payload` (the llm-payload mod, see below).

| | Total at session start | Messages | Overhead | Skills | Agents | MCP (loaded) | Memory files |
|---|---|---|---|---|---|---|---|
| Before (paperclip-factory, global setup) | _fill from `.tmp/llm-payload.json` → `breakdown`_ | | | | | | |
| After (paperclip-factory, fresh `claude -p`) | **18.2k** | 1.5k | ~16.7k | 8.0k | 1.1k | 0.6k (+0.7k instructions) | 1.7k |
| After, web (blog) | **44.7k** | 1.5k | ~43.2k | 8.3k | 1.6k (+0.5k project agent) | 0.6k (+0.7k) | **27.4k** (CLAUDE.md 13.5k + AGENTS.md 13.8k) |
| After, design (lapse) | **20.0k** | 1.5k | ~18.5k | 9.1k | 1.1k | 0.6k (+0.7k) | 3.2k |

Skills breakdown after: claude.ai sync 3.4k (14), built-in 2.2k (14), agentmemory 1.5k (17), ponytail 0.8k (6), project 0.15k (2).

## Known gaps and improvement candidates
1. **claude.ai-synced skills (14, ~3.4k tokens)** still load everywhere (`~/.claude/skills/synced`, e.g. `anthropic-skills:*`). This is now the biggest skills cost. Find the account-level toggle, or use `skillOverrides: { "<name>": "off" }` per repo.
2. **User agents (14 still listed, ~1.1k)** in `~/.claude/agents` are global; agents can't be disabled per repo. Move them into the repos that use them (spec workflow: architect/developer/reviewer/discoverer…; UX: ux-*, impeccable-*).
3. **`~/.agents/skills` (33)** are still global for Cursor/Codex. Removing them means adding agentmemory skills to repo locks for non-Claude agents, without linking them for Claude (the plugin already provides them).
4. **agentmemory plugin skills (17, 1.5k)**: consider `skillOverrides` `name-only` for the reference skills (`agentmemory-*`).
5. **Lockfile restore is all-or-nothing**: one stale entry fails the whole restore (orchestrator's `backlog`). `cc-profile` falls back to per-skill installs. Check old lockfiles for stale entries.
6. **Removing a profile doesn't remove its entries**: repo values win in the merge. Clean up by hand.
7. **MCP is Claude-only**: `.mcp.json` doesn't cover `.cursor/mcp.json` or Codex.
8. **impeccable, graphify** have no known source repo, so they're in no profile (copies in the backup).
9. **Commit**: done, cc-profile hunks only. Not committed: careerops (detached HEAD), backlog.md and telugu-channel (no commits yet), juice-bot (pre-commit test `tests/auth.test.ts` tenant-isolation fails, unrelated; files left staged).

## Next-session checklist
- [x] `claude -p "/context"` in 3 repos (base, web, design) and fill the table.
- [ ] Load the mod: `claude --plugin-dir ~/code/llm-payload`, then `/payload`. Watch the overhead bar and live feed over a real task.
- [x] Verify agentmemory still works in a repo (hooks, `/recall`, MCP tools).
- [x] Commit the repos and delete the generator.
- [x] Gaps 1–3 decided (2026-10-04):
  1. claude.ai-synced skills: accepted as-is.
  2. `~/.claude/agents` (19): deleted; the matching skills replace them. Backup: `~/.claude-backup-2026-10-04/agents/`.
  3. `~/.agents/skills`: custom skills live in `~/code/skills` (`ugudlado/skills`, private) and are installed per repo with `npx skills add ugudlado/skills -s <name> -a claude-code -a codex -a cursor -y`. Base: explorer, designer, developer, code-reviewer, design-reviewer, scratchpad, commit-group. Design repos: ux-*, loop-design. blog: substack, humanizer. orchestrator/workflows/buzz: orchestrate, workflow-creator. vault: research/teaching/vault/goal skills. algoviz: ideator. wordsmith: portless. Global `~/.agents/skills` + `.skill-lock.json` moved to `~/.claude-backup-2026-10-04/agents-global/`.
- [x] Move the llm-payload mod into a repo: `~/code/llm-payload` (local git, no remote).

## Rollback
`cp ~/.claude-backup-2026-10-04/settings.json ~/.claude/`; `ln -s ~/code/shell/src/claude/CLAUDE.md ~/.claude/CLAUDE.md`; `cp ~/.claude-backup-2026-10-04/AGENTS.md ~/`; move `claude-skills/*` back to `~/.claude/skills/`; re-add MCP from `user-mcp.json` (`claude mcp add -s user …`). In repos: `git checkout`/`git clean` the cc-profile files.
