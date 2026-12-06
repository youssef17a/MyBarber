#!/usr/bin/env bash
set -Eeuo pipefail
HTTPS_PORT="${PUBLIC_HTTPS_PORT:-5687}"
echo "=== Estado de servicios MYBARBER (puerto HTTPS LAN: ${HTTPS_PORT}) ==="
for svc in nginx postgresql redis-server mybarber; do
  if systemctl is-active --quiet "$svc" 2>/dev/null; then
    echo "  [ACTIVO]   $svc"
  else
    echo "  [INACTIVO] $svc"
  fi
done
echo "--- Disco ---"
df -h / /opt/mybarber 2>/dev/null || df -h /
echo "--- Último healthcheck interno (:3000) ---"
curl -fsS http://127.0.0.1:3000/api/v1/health || echo "Backend no responde en :3000"
echo "--- Último healthcheck HTTPS LAN (:${HTTPS_PORT}) ---"
curl -kfsS "https://127.0.0.1:${HTTPS_PORT}/api/v1/health" || echo "Nginx HTTPS no responde en :${HTTPS_PORT}"
