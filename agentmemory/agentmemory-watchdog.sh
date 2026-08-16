#!/usr/bin/env bash
# Watchdog for agentmemory hub (launchd interval job).
# iii-engine 0.11.2 drops HTTP routes after worker reconnect (rohitg00/agentmemory#1013):
# port stays live but /agentmemory/* returns 404. Recovery = kill stale iii + kickstart.
set -uo pipefail

HEALTH="http://127.0.0.1:3111/agentmemory/health"
LOG="${HOME}/.agentmemory/watchdog.log"
UID_NUM="$(id -u)"

if curl -sf -m 8 "$HEALTH" >/dev/null; then
	exit 0
fi

echo "$(date -u +%FT%TZ) unhealthy — recovering (kill iii on :3111 + kickstart)" >> "$LOG"
IIIPID="$(lsof -nP -tiTCP:3111 -sTCP:LISTEN || true)"
[[ -n "$IIIPID" ]] && kill "$IIIPID" 2>/dev/null
sleep 3
launchctl kickstart -k "gui/${UID_NUM}/dev.agentmemory" >> "$LOG" 2>&1

for _ in $(seq 1 30); do
	if curl -sf -m 5 "$HEALTH" >/dev/null; then
		echo "$(date -u +%FT%TZ) recovered" >> "$LOG"
		exit 0
	fi
	sleep 2
done
echo "$(date -u +%FT%TZ) recovery FAILED" >> "$LOG"
exit 1
