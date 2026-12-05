#!/usr/bin/env bash
set -Eeuo pipefail
INSTALL_DIR="${INSTALL_DIR:-/opt/mybarber}"
echo "[MYBARBER MAINTENANCE] Limpiando logs antiguos, caducando reservas pendientes y optimizando DB..."
find /var/log -name "mybarber-*.log.*" -mtime +30 -delete 2>/dev/null || true
if command -v psql >/dev/null 2>&1; then
  su - postgres -c "psql -d mybarber_prod -c 'VACUUM ANALYZE;'" || true
fi
curl -fsS -X POST http://127.0.0.1:3000/api/v1/system/maintenance >/dev/null 2>&1 || true
echo "[MYBARBER MAINTENANCE] Mantenimiento finalizado."
