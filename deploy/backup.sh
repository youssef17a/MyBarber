#!/usr/bin/env bash
set -Eeuo pipefail
INSTALL_DIR="${INSTALL_DIR:-/opt/mybarber}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/mybarber}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TS=$(date +%Y%m%d_%H%M%S)
DEST="$BACKUP_DIR/mybarber_backup_$TS"

mkdir -p "$DEST"

if command -v pg_dump >/dev/null 2>&1; then
  su - postgres -c "pg_dump mybarber_prod" | gzip > "$DEST/postgres_mybarber.sql.gz" || true
fi

if [[ -d "$INSTALL_DIR/data" ]]; then
  tar -czf "$DEST/sqlite_data.tar.gz" -C "$INSTALL_DIR" data
fi

if [[ -d "$INSTALL_DIR/uploads" ]]; then
  tar -czf "$DEST/uploads.tar.gz" -C "$INSTALL_DIR" uploads
fi

if [[ -f "$INSTALL_DIR/.env" ]]; then
  cp "$INSTALL_DIR/.env" "$DEST/.env.bak"
  chmod 600 "$DEST/.env.bak"
fi

tar -czf "$BACKUP_DIR/mybarber_${TS}.tar.gz" -C "$DEST" .
rm -rf "$DEST"

# Verificar integridad del archivo generado
tar -tzf "$BACKUP_DIR/mybarber_${TS}.tar.gz" >/dev/null
find "$BACKUP_DIR" -name "mybarber_*.tar.gz" -mtime +"$RETENTION_DAYS" -delete
echo "[MYBARBER BACKUP] Copia verificada: $BACKUP_DIR/mybarber_${TS}.tar.gz"
