#!/usr/bin/env bash
# Full-history distillation (claude-mem → agentmemory) for backlog + buzz,
# then scorecard runs. Launchd one-shot; logs to ~/.agentmemory/distill.log.
set -uo pipefail
cd "$HOME/code/shell/agentmemory"
export PATH="$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

# Wait for any in-flight consolidation run to finish (checkpoint file race).
while pgrep -f "consolidate-memories.ts" >/dev/null; do sleep 10; done

# All projects, largest-first, exact match (see consolidate-memories.ts).
sqlite3 -readonly "$HOME/.claude-mem/claude-mem.db" \
	"SELECT project FROM observations GROUP BY project HAVING COUNT(*) >= 20 ORDER BY COUNT(*) DESC" |
	xargs -P 2 -n 1 bash distill-one.sh

echo "=== scorecards ==="
for set in $(bun -e "console.log(Object.keys(Bun.YAML.parse(await Bun.file(process.env.HOME + '/code/shell/agentmemory/eval/tasks.yaml').text())).join(' '))" 2>/dev/null || echo "backlog buzz"); do
	echo "--- set: $set ---"
	EVAL_SET="$set" bun memory-eval-scorecard.ts
done
echo "=== all done ==="
