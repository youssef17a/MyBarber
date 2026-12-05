#!/usr/bin/env bash
set -Eeuo pipefail
INSTALL_DIR="${INSTALL_DIR:-/opt/mybarber}"
BACKUP_SCRIPT="$INSTALL_DIR/deploy/backup.sh"

echo "[MYBARBER UPDATE] Creando copia de seguridad previa..."
if [[ -x "$BACKUP_SCRIPT" ]]; then
  "$BACKUP_SCRIPT"
fi

cd "$INSTALL_DIR"
PREV_COMMIT=$(git rev-parse HEAD 2>/dev/null || echo "")

if git pull --ff-only; then
  (npm ci || npm install)
  npm run build
  systemctl restart mybarber.service
  if "$INSTALL_DIR/deploy/healthcheck.sh"; then
    echo "[MYBARBER UPDATE] Actualización completada correctamente."
  else
    echo "[MYBARBER UPDATE] Healthcheck fallido. Revirtiendo..." >&2
    [[ -n "$PREV_COMMIT" ]] && git reset --hard "$PREV_COMMIT"
    (npm ci || npm install) && npm run build
    systemctl restart mybarber.service
    exit 1
  fi
else
  echo "[MYBARBER UPDATE] Error al actualizar repositorio Git." >&2
  exit 1
fi
