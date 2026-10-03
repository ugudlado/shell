#!/usr/bin/env python3
"""ccstatusline custom-command widget: active agentmemory scratchpad for this repo/branch.
Reads Claude Code's statusline JSON on stdin; prints nothing when there is no scratchpad.
Label rule mirrors the scratchpad mod's slotLabel(). ponytail: duplicated rule, share a module if it drifts."""
import json, os, re, subprocess, sys, urllib.request

def git(cwd, *a):
    r = subprocess.run(["git", "-C", cwd, *a], capture_output=True, text=True, timeout=1)
    return r.stdout.strip() if r.returncode == 0 else ""

def label(repo, branch):
    t = re.search(r"([a-z]+)-(\d+)", branch, re.I)
    raw = f"{t[1]}_{t[2]}" if t else f"{repo}_{branch or 'detached'}"
    clean = re.sub(r"[^a-z0-9_]+", "_", raw.lower()).strip("_")
    return clean if re.match(r"[a-z]", clean) else f"n_{clean}"

try:
    data = json.load(sys.stdin)
    cwd = (data.get("workspace") or {}).get("current_dir") or data.get("cwd") or os.getcwd()
    top = git(cwd, "rev-parse", "--show-toplevel")
    if not top:
        sys.exit(0)
    lab = label(os.path.basename(top), git(cwd, "branch", "--show-current"))
    with urllib.request.urlopen(f"http://localhost:3111/agentmemory/slot?label={lab}", timeout=0.4) as r:
        content = json.load(r)["slot"]["content"]
    entries = sum(1 for l in content.split("## Log", 1)[-1].splitlines() if l.startswith("- ")) if "## Log" in content else 0
    goal = next((l.strip() for l in content.split("## Goal", 1)[-1].split("\n## ", 1)[0].splitlines()[1:] if l.strip() and not l.strip().startswith(("<", "#"))), "")
    print(f"✎ {lab} · {entries} log" + (f" · {goal[:40]}" if goal else ""))
except Exception:
    pass  # no slot / hub down: show nothing
