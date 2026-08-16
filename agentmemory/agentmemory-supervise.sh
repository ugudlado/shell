#!/usr/bin/env bash
# Prefer launchd KeepAlive (survives Cursor/agent shell teardown).
# Fallback: one-shot nohup (dies when the parent tool session ends on macOS).
set -euo pipefail

PLIST_SRC="$(cd "$(dirname "$0")" && pwd)/dev.agentmemory.plist"
PLIST_DST="${HOME}/Library/LaunchAgents/dev.agentmemory.plist"

mkdir -p "${HOME}/.agentmemory" "${HOME}/Library/LaunchAgents"

# Don't clobber an existing .env — it may hold real API keys (LLM compression).
[[ -f "${HOME}/.agentmemory/.env" ]] || cat > "${HOME}/.agentmemory/.env" <<'EOF'
AGENTMEMORY_INJECT_CONTEXT=true
AGENTMEMORY_TOOLS=core
AGENTMEMORY_AUTO_COMPRESS=false
TOKEN_BUDGET=2000
AGENTMEMORY_URL=http://localhost:3111
EMBEDDING_PROVIDER=local
AGENTMEMORY_SUPPRESS_COST_WARNING=1
GEMINI_API_KEY=
OPENAI_API_KEY=
VOYAGE_API_KEY=
COHERE_API_KEY=
OPENROUTER_API_KEY=
EOF

cp "$PLIST_SRC" "$PLIST_DST"

# Stop any ad-hoc instance first
agentmemory stop --force >/dev/null 2>&1 || true
pkill -f 'iii.*--config' >/dev/null 2>&1 || true

UID_NUM="$(id -u)"
launchctl bootout "gui/${UID_NUM}/dev.agentmemory" 2>/dev/null || true
launchctl bootstrap "gui/${UID_NUM}" "$PLIST_DST"
launchctl enable "gui/${UID_NUM}/dev.agentmemory" 2>/dev/null || true
launchctl kickstart -k "gui/${UID_NUM}/dev.agentmemory"

ok=0
for _ in $(seq 1 60); do
	if curl -sf "http://127.0.0.1:3111/agentmemory/health" >/dev/null; then
		ok=1
		break
	fi
	sleep 1
done
if [[ "$ok" -ne 1 ]]; then
	echo "agentmemory failed to become healthy" >&2
	tail -40 "${HOME}/.agentmemory/launchd.err.log" >&2 || true
	exit 1
fi

echo "agentmemory healthy via launchd (KeepAlive)"
echo "  health:  http://127.0.0.1:3111/agentmemory/health"
echo "  viewer:  http://127.0.0.1:3113"
echo "  stop:    launchctl bootout gui/${UID_NUM}/dev.agentmemory"
echo
echo "Note: iii-engine 0.11.2 can drop HTTP routes after reconnect"
echo "(https://github.com/rohitg00/agentmemory/issues/1013). launchd KeepAlive"
echo "restarts the worker if the process exits; if you see HTTP 404 with a live"
echo "port, run: launchctl kickstart -k gui/${UID_NUM}/dev.agentmemory"
