#!/usr/bin/env bash
set -Eeuo pipefail
INSTALL_DIR="${INSTALL_DIR:-/opt/mybarber}"
echo "[MYBARBER REPAIR] Reparando permisos, directorios y reiniciando servicios..."
mkdir -p "$INSTALL_DIR/uploads" "$INSTALL_DIR/data"
chown -R mybarber:mybarber "$INSTALL_DIR" 2>/dev/null || true
chmod 600 "$INSTALL_DIR/.env" 2>/dev/null || true
nginx -t && systemctl reload nginx || true
systemctl restart redis-server postgresql mybarber.service || true
"$INSTALL_DIR/deploy/healthcheck.sh"
