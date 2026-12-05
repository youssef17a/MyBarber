#!/usr/bin/env bash
set -Eeuo pipefail
URL="${1:-http://127.0.0.1:3000/api/v1/health}"
RESP=$(curl -fsS --max-time 5 "$URL")
echo "$RESP" | grep -q '"status":"ok"'
echo "[HEALTHCHECK OK] $RESP"
