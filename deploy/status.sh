#!/usr/bin/env bash
set -Eeuo pipefail
echo "=== Estado de servicios MYBARBER (amrani09.ddns.net) ==="
for svc in nginx postgresql redis-server mybarber; do
  if systemctl is-active --quiet "$svc" 2>/dev/null; then
    echo "  [ACTIVO]   $svc"
  else
    echo "  [INACTIVO] $svc"
  fi
done
echo "--- Disco ---"
df -h / /opt/mybarber 2>/dev/null || df -h /
echo "--- Último healthcheck ---"
curl -fsS http://127.0.0.1:3000/api/v1/health || echo "Backend no responde en :3000"
