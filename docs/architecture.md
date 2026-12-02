# shell: architecture

How shell is built. Keep it short and current; update it in the PR that changes it. The directory tree and the symlink and hook tables are in [README.md](../README.md); `spec/project.yaml` has the Spec workflow's own context.

## Overview

A dotfiles repo with no application code. Setup is a set of bash scripts driven by a Makefile:

- `setup.sh` picks the platform installer (`scripts/setup-macos.sh` or `scripts/setup-linux.sh`), which source `scripts/setup-common.sh` (shared functions) and install packages from `src/installers/` (`mac/Brewfile`).
- `src/home/` is a GNU Stow package mapped 1:1 into `$HOME` (`.zshrc`, `.bashrc`, `.gitconfig`, ccstatusline settings).
- `src/claude/` is Claude Code config (`settings.json`, hooks, skills, `RTK.md`, statusline script), symlinked into `~/.claude/` by `configure_claude_code()` because `~/.claude/` also holds runtime data that must not be versioned.
- `src/hooksmith/` holds Hooksmith rules (`rules/*.yaml`) and the scripts they call; see the known gaps in [setup-notes.md](setup-notes.md) for how these reach Hooksmith.
- `src/linear/config.yaml` is linked to `~/.config/linear/` and read by Spec step files.
- `spec/` holds the Spec workflow: `project.yaml` (vision, rules, learnings, schemas, sign-off policy) and `changes/archive/` (finished changes).
- `.cursor/rules/`, `AGENTS.md`, `RULES.md`, `SOUL.md`, `DUTIES.md` and `agent.yaml` are the agent-facing layer for Cursor and the GitAgent layout; `configure_cursor()` links Cursor rules and skills into `~/.cursor/`.
- `agentmemory/` holds scripts of the retired agentmemory memory plane (see [setup-notes.md](setup-notes.md)); shared memory is now Basic Memory.

## Layers and where code goes

- A standard dotfile: `src/home/<path as in $HOME>`. Stow creates per-file symlinks.
- Claude Code behaviour: `src/claude/` (whole directories are symlinked, so a new file there appears in `~/.claude/` at once). Never put Claude config in `src/home/`.
- A new hook: a YAML rule in `src/hooksmith/rules/` and its script in `src/hooksmith/scripts/` (how it gets built or loaded is an open gap, see [setup-notes.md](setup-notes.md)).
- A new package or CLI: `src/installers/mac/Brewfile` (and the Linux installer script).
- Setup logic shared by platforms: `scripts/setup-common.sh`; platform-specific steps in the platform script.
- Workflow definitions: `spec/` (schemas, step YAML, templates are the contract).

## Data

No database. State is files: the repo itself, symlinks into `$HOME`, `spec/changes/` (active and archived change folders with `state.yaml`) and Linear as the ticket store.

## Integrations

Homebrew and apt (packages), GNU Stow, Claude Code and Cursor (config targets), Hooksmith, ccstatusline, the Linear CLI/config (team `HL`), and the `~/code/orchestrator` repo (a separate repo, not part of this one) whose `install.sh`, living there, links its skills and agents into `~/.claude/` (per the README). Secrets are never stored here.

## Decisions

- Two strategies, not one: Stow for ordinary dotfiles, direct symlinks for Claude Code config, because `~/.claude/` mixes config with runtime data.
- Agent rules are repo-local, nothing global (2026-10-04, [agent-config-repo-local.md](agent-config-repo-local.md)): each repo declares its plugins, skills, MCP servers and rules, so sessions don't carry unrelated overhead.
- `spec/project.yaml` is the single source of project context for the Spec workflow; `AGENTS.md` links to it instead of copying it.
- Editing a linked file (`~/.claude/settings.json`) edits the repo, so changes show up in `git diff`.
