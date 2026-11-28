#!/usr/bin/env bash
# Build + start the AMPS demo-look stack on this machine (project amps-buildathon, :8081).
# Same command on every machine; data volumes are kept. There is deliberately no "down -v" here.
#
#   scripts/devup.sh
#
# Gemini key: taken from bvault (AMPS_KEY_REF, default amps-judges/AMPS_GEMINI_API_KEY) when
# bvault exists, else from deploy/.env / the environment. It is passed in the env only, never
# written to disk or printed.
# Private data overlay: AMPS_DATA_OVERLAY (a compose file kept outside the repo) is added if it exists.
set -euo pipefail
cd "$(dirname "$0")/.."

FILES=(-f deploy/compose.yaml -f deploy/compose.demo.yaml)
[ -n "${AMPS_DATA_OVERLAY:-}" ] && [ -f "$AMPS_DATA_OVERLAY" ] && FILES+=(-f "$AMPS_DATA_OVERLAY") \
  && echo "data overlay: on"

if [ -z "${AMPS_GEMINI_API_KEY:-}" ] && command -v bvault >/dev/null; then
  AMPS_GEMINI_API_KEY="$(bvault get "${AMPS_KEY_REF:-amps-judges/AMPS_GEMINI_API_KEY}" 2>/dev/null || true)"
  export AMPS_GEMINI_API_KEY
fi
[ -n "${AMPS_GEMINI_API_KEY:-}" ] && echo "gemini key: set (${#AMPS_GEMINI_API_KEY} chars)" || echo "gemini key: none (AI off)"

docker compose "${FILES[@]}" up -d --build

for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:8081/openapi.json || true)
  [ "$code" = 200 ] && break; sleep 4
done
echo "app $(curl -s -o /dev/null -w '%{http_code}' http://localhost:8081/) · api ${code:-?} · $(git rev-parse --short HEAD) → http://localhost:8081"
