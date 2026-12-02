# Working on shell (for agents)

shell is the owner's dotfiles and developer-tooling repo: cross-platform (macOS and Linux) shell, git and editor config applied with GNU Stow, plus Claude Code and Cursor config, Hooksmith hook rules, a Linear config and a Spec workflow (`spec/`). Stack: zsh/bash scripts, a Makefile, YAML and Markdown, no application code. [README.md](README.md) is the full guide; `spec/project.yaml` holds the Spec workflow's context (vision, gotchas, learnings, quality bar).

## Commands

| What | Command |
| --- | --- |
| Lint | none (no linter; shell syntax is checked by `make validate`) |
| Types | none |
| Tests | `make validate` (symlink health, `.zshrc` / `.bashrc` syntax) and `make doctor` (tools and system health); `make dry-run` previews stow changes, `make diff` compares repo and home |
| Build | none. Hooksmith rules: run `hooksmith build` after editing `src/hooksmith/rules/` |
| Dev | `make setup` (first install), `make deploy` (backup conflicts and stow), `make restow`, `make help` for the rest |

## Read before you change

- **What it is for and its constraints:** [PRODUCT.md](PRODUCT.md) (repo rules also in [RULES.md](RULES.md), [SOUL.md](SOUL.md), [DUTIES.md](DUTIES.md) for Cursor).
- **How it's built:** [docs/architecture.md](docs/architecture.md); layout and symlink tables in [README.md](README.md).
- **Decisions, upkeep log and known gaps:** [docs/setup-notes.md](docs/setup-notes.md); why agent config is repo-local: [docs/agent-config-repo-local.md](docs/agent-config-repo-local.md).
- Other: [TROUBLESHOOTING.md](TROUBLESHOOTING.md), [tools/README.md](tools/README.md) (MCP registry stub), [docs/backlog-md-cli.md](docs/backlog-md-cli.md) (Backlog.md CLI reference, moved out of this file; this repo has no `backlog/` folder).

## Rules

- **There is no CI and no automated test suite.** Verify with `make validate`, `make doctor` and `make dry-run` (and `zsh -n` / `bash -n` on scripts you touch) before you push or merge, and paste the output in the PR.
- **Stow vs Claude boundary:** `src/home/` is stowed 1:1 into `$HOME`; Claude Code config lives in `src/claude/` and is symlinked into `~/.claude/` by `configure_claude_code()`, never stowed. Hooksmith config (`src/hooksmith/`) links to `~/.config/hooksmith/`, `src/linear/config.yaml` to `~/.config/linear/`.
- **Live links:** `~/.claude/settings.json` and `~/.config/hooksmith/rules/*.yaml` are symlinks into this repo, so editing them edits the repo (it shows in `git diff`), and changes affect the running machine at once. `ccstatusline` widgets live in `src/home/.config/ccstatusline/settings.json`, but its `statusLine` command is in `src/claude/settings.json`.
- **Agent rules are repo-local:** there is no global `~/.claude/CLAUDE.md`; each repo's `AGENTS.md` is the one instruction file.
- **Spec work:** under `spec/`, schemas, step YAML and templates are the contract; don't skip phases or gates without a human decision. Update `state.yaml` after each step. Re-read `package.json` after any `pnpm add`.
- Minimal diffs; no secrets or host-specific paths in committed files.
- The checkout at `~/code/shell` is what the machine is linked to: keep it on `main`, and do branch work in a `.tmp/` worktree; don't run `make setup`, `deploy` or `restow` from a worktree, as that would relink `$HOME` to it.

<!-- shared-rules:start v=246e2137 (synced from Hawkeye skills/project-setup/agent-files/shared-rules.md; edit it there) -->
## Shared rules (every project)

Every repo carries the same copy of this section, so each one works on its own without user-global instructions. Don't edit it here: change the source in Hawkeye (`skills/project-setup/agent-files/shared-rules.md`) and sync it to the repos with `pnpm agent-files`.

### Memory

- Shared memory is **Basic Memory** (MCP server `basic-memory`, project `memory`), used by Claude Code, Codex, pi and Hermes on every machine, so work can move between agents.
- Before starting, search it for this repo (`bm_search`, then `bm_read` or `bm_context`). Recent sessions from other agents are there.
- Save durable facts, decisions and preferences with `bm_write` into `<repo>/notes/` (the git repo's name; a worktree counts as its repo), or `global/notes/` when they aren't tied to one repo. Read first and update an existing note instead of adding a near-duplicate. Session notes are captured automatically; don't write them by hand.
- Decisions and known gaps about this repo's own setup also go in `docs/setup-notes.md`.

### Project docs

Every repo has the same docs, and `AGENTS.md` links them under **Read before you change**:

- `PRODUCT.md`: what the product is, who it's for, what it must and must never do. Product truth; read it before changing behaviour.
- `docs/architecture.md`: how it's built: layers and where code goes, data flow, storage, integrations, and the decisions behind them.
- `docs/setup-notes.md`: decisions about tooling, the upkeep log, known gaps.
- `README.md`: how a person runs it.

When a change alters what one of these says, update it in the same PR. Keep `AGENTS.md` to what an agent needs every session and link the rest.

### How work is done

- A change that ends in a PR follows the `develop` skill. The development skills (`explorer`, `designer`, `design-reviewer`, `developer`, `code-reviewer`, `qa-tester`, `learner`) live in `ugudlado/agent-skills` (`~/code/agent-skills`); improve them there, not in a copy.
- New projects, setup gaps, security reviews and upkeep (PR triage, green checks, branch cleanup) follow Hawkeye's `skills/project-setup` skill.
- Keep the main checkout on `main` with no uncommitted changes. Do branch work in a worktree inside the repo's own `.tmp/` folder (`git worktree add .tmp/<slug> -b <branch>`; `.tmp/` is git-ignored). Repo scratch files go in `.tmp/` too.
- Commit, push, open or merge a PR only when asked. Run the repo's checks (the Commands above) before calling a PR ready; when the repo has no CI, paste the local results in the PR.
- After a merge, delete the branch locally and on `origin`. When cleaning up, compare a branch's content with `main`: `git branch --merged` misses squash merges.
- The repo is self-sufficient: the rules, plugins and MCP servers it needs are declared in it (`AGENTS.md`, `.claude/settings.json`, `.mcp.json`), not in user-global config. `AGENTS.md` is the one instruction file every agent reads; there is no `CLAUDE.md`.
- Skills are installed per repo with `npx skills` and pinned in `skills-lock.json` (committed); `.agents/skills/` and the `.claude/skills/<name>` links are git-ignored. After cloning, and in each new `.tmp/<slug>` worktree (both folders are git-ignored), restore them with `npx -y skills@1.10.0 install -a claude-code codex -y`. Never install skills globally (`-g`).

### Working rules

- When a constraint is ambiguous (units, types, API shape), state your assumption before building.
- Before a destructive or scope-expanding change (deleting files or branches, changing tracked config), say why and check there isn't a smaller fix.
- Check versions, libraries and external APIs in their docs or on the web, not from memory. Before planning tests, check the test tooling is actually installed.
- Secrets are never printed, logged or committed. Keep `.env*` ignored and an `.env.example` instead.
- Flag a security issue outside the task's scope; don't fix it silently.
- If you don't know, say so and say how you'd find out.
- In a sandbox, `gh` and `git push` can fail with a TLS error (`x509: OSStatus -26276`), and tests that bind a local port fail when port binding is blocked. Re-run those outside the sandbox before calling it a bug.

### Communication

- Short by default, conclusions first. No filler. Don't play down technical risk.
- Disagree when you have a reason, and say how sure you are. When something is unclear, ask one focused question.

### Models

- **Opus drives**: it orchestrates, plans, scopes, integrates and makes the decisions.
- **Fable reviews**: plans before implementation, and code and PRs before merge.
- **Smaller models execute**: Sonnet by default, Haiku for mechanical edits, Opus for judgment-heavy execution (cross-cutting refactors, tricky merges, subtle debugging). The driver checks their result (runs the checks, reads the diff) before committing.
<!-- shared-rules:end -->
