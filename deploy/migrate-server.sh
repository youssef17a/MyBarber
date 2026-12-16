#!/usr/bin/env bash
# ==============================================================================
# MYBARBER — Script auxiliar de migración de Servidor Origen (SRV1) -> Destino (SRV2)
# Ejecutar en SRV1 (origen) para empaquetar y enviar todo a SRV2 por SSH/SCP
# ==============================================================================
set -Eeuo pipefail

INSTALL_DIR="${INSTALL_DIR:-/opt/mybarber}"
TARGET_SSH="${1:-}"
REMOTE_DIR="${2:-/tmp}"

if [[ -z "$TARGET_SSH" ]]; then
  echo "Uso: sudo ./deploy/migrate-server.sh usuario@IP_NUEVO_SERVIDOR"
  exit 1
fi

TS=$(date +%Y%m%d_%H%M%S)
STAGE_DIR=$(mktemp -d)
trap 'rm -rf "$STAGE_DIR"' EXIT

echo "[1/4] Creando snapshot consistente de datos y uploads en $INSTALL_DIR..."
mkdir -p "$STAGE_DIR/data" "$STAGE_DIR/uploads"

if [[ -d "$INSTALL_DIR/data" ]]; then
  cp -a "$INSTALL_DIR/data/." "$STAGE_DIR/data/"
fi
if [[ -d "$INSTALL_DIR/uploads" ]]; then
  cp -a "$INSTALL_DIR/uploads/." "$STAGE_DIR/uploads/"
fi
if [[ -f "$INSTALL_DIR/.env" ]]; then
  cp "$INSTALL_DIR/.env" "$STAGE_DIR/.env.migration"
  chmod 600 "$STAGE_DIR/.env.migration"
fi

BUNDLE="/tmp/mybarber-migration-${TS}.tar.gz"
tar -czf "$BUNDLE" -C "$STAGE_DIR" .
chmod 600 "$BUNDLE"

echo "[2/4] Transfiriendo paquete cifrado por SCP a $TARGET_SSH:$REMOTE_DIR..."
scp "$BUNDLE" "${TARGET_SSH}:${REMOTE_DIR}/mybarber-migration-${TS}.tar.gz"

echo "[3/4] Limpiando paquete temporal local..."
rm -f "$BUNDLE"

echo "[4/4] Listo. Ahora ejecuta en el servidor destino ($TARGET_SSH):"
echo "  1) sudo ./install.sh --domain mybarber.es --https-port 443"
echo "  2) sudo /opt/mybarber/deploy/restore.sh ${REMOTE_DIR}/mybarber-migration-${TS}.tar.gz"
echo "  3) Si deseas conservar exactamente el mismo SESSION_SECRET/SMTP/Stripe, extrae .env.migration al .env destino y reinicia:"
echo "     sudo systemctl restart mybarber.service"
