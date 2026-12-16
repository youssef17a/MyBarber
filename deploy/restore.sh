#!/usr/bin/env bash
set -Eeuo pipefail
ARCHIVE="${1:-}"
INSTALL_DIR="${INSTALL_DIR:-/opt/mybarber}"

if [[ -z "$ARCHIVE" || ! -f "$ARCHIVE" ]]; then
  echo "Uso: sudo ./restore.sh /ruta/al/mybarber-backup.tar.gz" >&2
  exit 1
fi

TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

tar -xzf "$ARCHIVE" -C "$TMP_DIR"
systemctl stop mybarber.service || true

# Formato A: backup de cron servidor (postgres_mybarber.sql.gz + sqlite_data.tar.gz + uploads.tar.gz)
if [[ -f "$TMP_DIR/postgres_mybarber.sql.gz" ]] && command -v psql >/dev/null 2>&1; then
  gunzip -c "$TMP_DIR/postgres_mybarber.sql.gz" | su - postgres -c "psql mybarber_prod"
fi

if [[ -f "$TMP_DIR/sqlite_data.tar.gz" ]]; then
  tar -xzf "$TMP_DIR/sqlite_data.tar.gz" -C "$INSTALL_DIR"
fi

if [[ -f "$TMP_DIR/uploads.tar.gz" ]]; then
  tar -xzf "$TMP_DIR/uploads.tar.gz" -C "$INSTALL_DIR"
fi

# Formato B: backup descargado desde el panel Superadmin (data/mybarber.db + uploads/)
if [[ -f "$TMP_DIR/data/mybarber.db" ]]; then
  mkdir -p "$INSTALL_DIR/data"
  rm -f "$INSTALL_DIR/data/mybarber.db-wal" "$INSTALL_DIR/data/mybarber.db-shm"
  cp "$TMP_DIR/data/mybarber.db" "$INSTALL_DIR/data/mybarber.db"
fi

if [[ -d "$TMP_DIR/uploads" ]]; then
  mkdir -p "$INSTALL_DIR/uploads"
  cp -a "$TMP_DIR/uploads/." "$INSTALL_DIR/uploads/"
fi

chown -R mybarber:mybarber "$INSTALL_DIR"
systemctl start mybarber.service
echo "[MYBARBER RESTORE] Restauración completada desde $ARCHIVE"
