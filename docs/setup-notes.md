# Setup notes

Decisions about shell's tooling and checks, the upkeep log, and gaps that are known but not yet fixed. Newest first.

## 2026-12-02: agent docs

- `AGENTS.md` (repo facts plus the synced shared rules, the only agent instruction file) and this file follow Hawkeye's agent-files standard; `.tmp/` is git-ignored for worktrees.
- `AGENTS.md`'s own part was 819 lines, almost all the tool-generated Backlog.md CLI instructions. They moved verbatim to `docs/backlog-md-cli.md` (this repo has no `backlog/` folder); `AGENTS.md` now has the repo's Commands, Read before you change and Rules in about 30 lines. `backlog agents --update-instructions` would write the block back into `AGENTS.md`; move it again if that is ever run.
- The retired agentmemory and cc-profile text was dropped from `AGENTS.md`. `PRODUCT.md` and `docs/architecture.md` are new.
- Skills: `skills-lock.json` pins the per-repo skills; nothing had a dead source. The sync reported a failed `npx skills install` restore, not a missing skill.

## Known gaps (not filled on purpose)

- No CI, no linter and no automated tests; `make validate` and `make doctor` are the only checks, and `make validate` still checks for a `~/.claude/CLAUDE.md` link that no longer exists (removed 2026-10-04).
- Leftovers of retired tooling: the `agentmemory/` scripts and launchd plists, the `agentmemory@agentmemory` plugin in `.claude/settings.json`, the `.claude/profiles` file and the `cc-profile:claude` mention in `.cursor/rules/dotfiles-gitagent.mdc`. `RULES.md` and `agent.yaml` still say CLAUDE.md is a pointer.
- `skills/README.md`, `agent.yaml` and `README.md` still point at `~/code/orchestrator/skills/` and `src/claude/skills/`, but `src/claude/skills/` now holds only `rtk`.
- Linux setup (`scripts/setup-linux.sh`) is not verified here; only macOS was seen in use.
- `hooksmith build` does not exist: Hooksmith 3.0.3 has eval, init, doctor, list, convert and pack. `RULES.md` and `spec/project.yaml` still tell people to run it. How `src/hooksmith/` should reach Hooksmith is unresolved.
- The claim that `~/.config/hooksmith/rules/*.yaml` are symlinks into this repo is false: that directory holds `.map.json` and `packs/`, and Hooksmith reads `hooks/`. `RULES.md` and `spec/project.yaml` still say it; the old text was dropped from `AGENTS.md` and `docs/architecture.md`.
