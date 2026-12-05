#!/usr/bin/env bash
set -Eeuo pipefail
INSTALL_DIR="${INSTALL_DIR:-/opt/mybarber}"
PURGE_DATA=false
[[ "${1:-}" == "--purge-data" ]] && PURGE_DATA=true

echo "Desinstalando servicios MYBARBER de forma controlada..."
systemctl stop mybarber.service 2>/dev/null || true
systemctl disable mybarber.service 2>/dev/null || true
rm -f /etc/systemd/system/mybarber.service
systemctl daemon-reload
rm -f /etc/nginx/sites-enabled/mybarber.conf /etc/nginx/sites-available/mybarber.conf
nginx -t && systemctl reload nginx || true

if $PURGE_DATA; then
  read -rp "ADVERTENCIA: ¿Eliminar también base de datos y archivos en $INSTALL_DIR? [escribe ELIMINAR]: " confirm
  if [[ "$confirm" == "ELIMINAR" ]]; then
    rm -rf "$INSTALL_DIR"
    su - postgres -c "psql -c 'DROP DATABASE IF EXISTS mybarber_prod;'" || true
    echo "Datos eliminados."
  fi
else
  echo "Los datos en $INSTALL_DIR y PostgreSQL se han conservado intactos."
fi
