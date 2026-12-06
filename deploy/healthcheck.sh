#!/usr/bin/env bash
set -Eeuo pipefail
URL="${1:-http://127.0.0.1:3000/api/v1/health}"
HTTPS_PORT="${PUBLIC_HTTPS_PORT:-5687}"
RESP=$(curl -fsS --max-time 5 "$URL")
echo "$RESP" | grep -q '"status":"ok"'
echo "[HEALTHCHECK BACKEND :3000 OK] $RESP"

if curl -kfsS --max-time 5 "https://127.0.0.1:${HTTPS_PORT}/api/v1/health" >/dev/null 2>&1; then
  echo "[HEALTHCHECK HTTPS LAN :${HTTPS_PORT} OK]"
fi
