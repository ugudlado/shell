#!/usr/bin/env bash
# Import transcript files one-by-one via REST, skipping sessions already in the
# store (re-importing a session APPENDS observations — no dedupe — so skipping
# by sessionId is the only safe resume).
# Usage: import-remaining-jsonl.sh <dir> [dir2 ...]
set -uo pipefail
BASE="http://127.0.0.1:3111/agentmemory"
DONE_LIST="$(mktemp)"
curl -sf -m 30 "$BASE/replay/sessions" | python3 -c "
import json,sys
d=json.load(sys.stdin)
rows = d if isinstance(d, list) else d.get('sessions', d.get('results', []))
for s in rows:
    sid = s.get('id') or s.get('sessionId') or ''
    if sid: print(sid)
" > "$DONE_LIST" || true
echo "already imported: $(wc -l < "$DONE_LIST" | tr -d ' ') sessions"

ok=0; skip=0; fail=0
for dir in "$@"; do
	while IFS= read -r f; do
		sid="$(basename "$f" .jsonl)"
		if grep -q "$sid" "$DONE_LIST" 2>/dev/null; then skip=$((skip+1)); continue; fi
		until curl -sf -m 8 "$BASE/health" >/dev/null; do echo "waiting healthy…"; sleep 5; done
		body="$(python3 -c "import json,sys; print(json.dumps({'path': sys.argv[1]}))" "$f")"
		if curl -sf -m 300 -X POST "$BASE/replay/import-jsonl" -H 'Content-Type: application/json' -d "$body" >/dev/null; then
			ok=$((ok+1))
		else
			fail=$((fail+1)); echo "FAIL $f"
		fi
		sleep 0.3
		if (( (ok+fail) % 50 == 0 )); then echo "progress ok=$ok skip=$skip fail=$fail"; fi
	done < <(find "$dir" -name '*.jsonl' -type f)
done
echo "done ok=$ok skip=$skip fail=$fail"
