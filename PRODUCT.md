# shell: product

What shell is, who it's for and the rules it must keep. Facts come from `spec/project.yaml`, [README.md](README.md) and [RULES.md](RULES.md) where they state them; everything else is inferred from the repository.

## What it does

shell is the owner's personal development environment as code: dotfiles (zsh, bash, git, ccstatusline) applied with GNU Stow, Claude Code and Cursor configuration (settings, hooks, skills, agents, templates), Hooksmith hook rules, a Linear config, and the Spec workflow definitions the owner's agent tooling follows. One `make setup` brings a new macOS or Linux machine to the same state. Its stated purpose is a development environment that is frictionless, reproducible across machines and continuously improving through autonomous workflow tooling (`spec/project.yaml`).

## Users

- **The owner (Mahesh), a solo developer** working across many repos on macOS and Linux machines: needs a new machine or repo to behave the same without manual setup. (From `spec/project.yaml`.)
- **Agents** (Claude Code, Cursor, Codex and others) working in this repo and in every repo that uses the shared workflow tooling: need clear, agent-agnostic rules and hooks.

## Must

- Be reproducible: `make setup` / `make deploy` give the same result on a clean macOS or Linux machine, and `make validate` and `make doctor` report the truth about it.
- Keep Claude Code config under `src/claude/` (symlinked into `~/.claude/`) and stowed dotfiles under `src/home/` (mapped 1:1 into `$HOME`); the two are never mixed.
- Benefit all repos that use the shared workflow infrastructure, not just this one.
- Keep workflow rules agent-agnostic and evidence-based: no completion claim without running a check and showing output.
- Keep diffs minimal and the Spec workflow's gates (specify and diagnose sign-offs, retry limit of 3) intact unless a human decides otherwise.

## Must not

- Commit secrets, API keys, tokens or host-specific paths.
- Wipe or replace the owner's whole `~/.claude/` runtime directory (cache, transcripts, plugin data) or edit `~/.cursor/` settings beyond the documented symlinks.
- Add a global `~/.claude/CLAUDE.md` or other user-global agent rules: every repo carries its own `AGENTS.md`.
- Grow unrelated application features inside this repo.

## Not now

- A structured MCP registry that generates Claude and Cursor MCP config (`tools/` and `scripts/generate-mcp-config.sh` are stubs).
- A fully autonomous development loop that picks, runs and learns from work without a human (the stated direction in `spec/project.yaml`, not built).
- Windows support (not covered by the setup scripts). (Inferred.)
