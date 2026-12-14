#!/usr/bin/env bash
# ==============================================================================
# MYBARBER — Instalador Automático para Ubuntu Server LTS (22.04 / 24.04)
# Dominio por defecto: mybarber.es
# Registro seguro (sin secretos): /var/log/mybarber-install.log
# ==============================================================================
set -Eeuo pipefail

LOG_FILE="/var/log/mybarber-install.log"
DOMAIN="mybarber.es"
ADMIN_DOMAIN="admin.mybarber.es"
HTTPS_PORT="443"
ADMIN_EMAIL=""
APP_NAME="MYBARBER"
TIMEZONE="Europe/Madrid"
INSTALL_DIR="/opt/mybarber"
BACKUP_DIR="/var/backups/mybarber"
STORAGE_MODE="local"
NON_INTERACTIVE=false
DRY_RUN=false
CHECK_ONLY=false
ENABLE_HTTPS=true

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; BLUE='\033[0;34m'; NC='\033[0m'

log_msg() {
  local level="$1"; shift
  local ts; ts=$(date '+%Y-%m-%d %H:%M:%S')
  echo "[$ts] [$level] $*" | tee -a "$LOG_FILE" >/dev/null 2>&1 || true
  case "$level" in
    INFO)  echo -e "${BLUE}[INFO]${NC} $*" ;;
    OK)    echo -e "${GREEN}[OK]${NC}   $*" ;;
    WARN)  echo -e "${YELLOW}[WARN]${NC} $*" ;;
    ERR)   echo -e "${RED}[ERR]${NC}  $*" >&2 ;;
  esac
}

show_help() {
  cat <<EOF
Uso: sudo ./install.sh [OPCIONES]

Opciones:
  --help                 Muestra esta ayuda y sale
  --check                Verifica compatibilidad del sistema sin instalar nada
  --dry-run              Simula la instalación paso a paso sin aplicar cambios
  --non-interactive      Ejecuta sin preguntas interactivas usando defaults o flags
  --domain <dominio>     Dominio o IP LAN principal (por defecto: mybarber.es)
  --admin-domain <dom>   Dominio del panel admin (por defecto: admin.mybarber.es)
  --https-port <puerto>  Puerto HTTPS Nginx LAN/WAN (por defecto: 443)
  --email <correo>       Correo del superadministrador y Certbot
  --timezone <zona>      Zona horaria IANA (por defecto: Europe/Madrid)
  --install-dir <ruta>   Directorio de instalación (por defecto: /opt/mybarber)
  --storage <modo>       Modo de almacenamiento: local | s3
  --no-https             Omite Let's Encrypt y usa certificado autofirmado LAN
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --help) show_help; exit 0 ;;
    --check) CHECK_ONLY=true; shift ;;
    --dry-run) DRY_RUN=true; shift ;;
    --non-interactive) NON_INTERACTIVE=true; shift ;;
    --domain) DOMAIN="$2"; shift 2 ;;
    --admin-domain) ADMIN_DOMAIN="$2"; shift 2 ;;
    --https-port) HTTPS_PORT="$2"; shift 2 ;;
    --email) ADMIN_EMAIL="$2"; shift 2 ;;
    --timezone) TIMEZONE="$2"; shift 2 ;;
    --install-dir) INSTALL_DIR="$2"; shift 2 ;;
    --storage) STORAGE_MODE="$2"; shift 2 ;;
    --no-https) ENABLE_HTTPS=false; shift ;;
    *) echo "Opción desconocida: $1"; show_help; exit 1 ;;
  esac
done

run_cmd() {
  if $DRY_RUN; then
    log_msg INFO "[DRY-RUN] $*"
  else
    eval "$@"
  fi
}

cleanup_on_error() {
  log_msg ERR "Instalación interrumpida en línea $1. Revisa $LOG_FILE o ejecuta deploy/repair.sh"
  exit 1
}
trap 'cleanup_on_error $LINENO' ERR

# 1. Comprobar privilegios
if [[ $EUID -ne 0 ]] && ! $CHECK_ONLY && ! $DRY_RUN; then
  echo "Este instalador debe ejecutarse como root (sudo ./install.sh)." >&2
  exit 1
fi

touch "$LOG_FILE" 2>/dev/null || LOG_FILE="/tmp/mybarber-install.log"
chmod 640 "$LOG_FILE" 2>/dev/null || true

log_msg INFO "=== Iniciando instalador MYBARBER (dominio: $DOMAIN) ==="

# 2. Detectar Ubuntu, arquitectura, RAM, disco e internet
if [[ -f /etc/os-release ]]; then
  . /etc/os-release
  log_msg INFO "Sistema detectado: $PRETTY_NAME ($(uname -m))"
  if [[ "${ID:-}" != "ubuntu" ]]; then
    log_msg WARN "Sistema no es Ubuntu Server LTS oficial; algunas rutas pueden variar."
  fi
fi

FREE_KB=$(df -Pk / | awk 'NR==2 {print $4}')
FREE_GB=$((FREE_KB / 1024 / 1024))
RAM_MB=$(free -m | awk '/Mem:/ {print $2}')
log_msg INFO "Recursos: ${RAM_MB}MB RAM | ${FREE_GB}GB disco libre en /"

if [[ $FREE_GB -lt 4 ]]; then
  log_msg ERR "Se requieren al menos 4 GB libres en /. Disponible: ${FREE_GB} GB"
  exit 1
fi

if ! curl -fsSL --max-time 5 https://deb.nodesource.com >/dev/null 2>&1; then
  log_msg WARN "No se pudo verificar conectividad externa a NodeSource; verifica DNS/red."
else
  log_msg OK "Conectividad a Internet verificada."
fi

if $CHECK_ONLY; then
  log_msg OK "Comprobación de requisitos completada correctamente."
  exit 0
fi

# 3. Parámetros interactivos si procede
if ! $NON_INTERACTIVE && [[ -t 0 ]]; then
  read -rp "Dominio o IP LAN principal [$DOMAIN]: " inp_domain || true
  DOMAIN="${inp_domain:-$DOMAIN}"
  read -rp "Dominio panel admin [$ADMIN_DOMAIN]: " inp_admin || true
  ADMIN_DOMAIN="${inp_admin:-$ADMIN_DOMAIN}"
  read -rp "Puerto HTTPS LAN/WAN [$HTTPS_PORT]: " inp_port || true
  HTTPS_PORT="${inp_port:-$HTTPS_PORT}"
  while [[ -z "$ADMIN_EMAIL" ]]; do
    read -rp "Correo del administrador (para Let's Encrypt y Superadmin): " ADMIN_EMAIL || true
  done
  read -rp "Zona horaria [$TIMEZONE]: " inp_tz || true
  TIMEZONE="${inp_tz:-$TIMEZONE}"
  read -rp "Directorio instalación [$INSTALL_DIR]: " inp_dir || true
  INSTALL_DIR="${inp_dir:-$INSTALL_DIR}"
else
  ADMIN_EMAIL="${ADMIN_EMAIL:-admin@${DOMAIN}}"
fi

if [[ ! "$DOMAIN" =~ ^[a-zA-Z0-9.-]+$ ]]; then
  log_msg ERR "Dominio o IP LAN inválido: $DOMAIN"
  exit 1
fi
if [[ ! "$HTTPS_PORT" =~ ^[0-9]+$ ]] || [[ "$HTTPS_PORT" -lt 1 ]] || [[ "$HTTPS_PORT" -gt 65535 ]]; then
  log_msg ERR "Puerto HTTPS inválido: $HTTPS_PORT"
  exit 1
fi

PUBLIC_URL="https://${DOMAIN}"
if [[ "$HTTPS_PORT" != "443" ]]; then
  PUBLIC_URL="https://${DOMAIN}:${HTTPS_PORT}"
fi

# 4. Detección de instalación previa + backup preventivo
if [[ -d "$INSTALL_DIR" ]]; then
  TS=$(date +%Y%m%d_%H%M%S)
  log_msg WARN "Instalación existente detectada en $INSTALL_DIR. Creando respaldo preventivo..."
  run_cmd "mkdir -p '$BACKUP_DIR'"
  run_cmd "tar -czf '$BACKUP_DIR/pre_install_${TS}.tar.gz' -C '$INSTALL_DIR' .env 2>/dev/null || true"
fi

# 5. Actualizar índices e instalar dependencias nativas Ubuntu
log_msg INFO "Instalando dependencias de sistema (Nginx, PostgreSQL, Redis, PHP-FPM, Node.js, FFmpeg, Certbot, UFW)..."
run_cmd "apt-get update -qq"
run_cmd "DEBIAN_FRONTEND=noninteractive apt-get install -y -qq curl gnupg2 ca-certificates lsb-release git unzip zip tar ufw fail2ban ffmpeg nginx postgresql postgresql-contrib redis-server supervisor certbot python3-certbot-nginx php-fpm php-pgsql php-redis php-mbstring php-xml php-curl php-zip php-gd composer"

if ! command -v node >/dev/null 2>&1 || [[ $(node -v | tr -d 'v' | cut -d. -f1) -lt 20 ]]; then
  log_msg INFO "Instalando Node.js 22 LTS..."
  run_cmd "curl -fsSL https://deb.nodesource.com/setup_22.x | bash -"
  run_cmd "DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs"
fi

run_cmd "timedatectl set-timezone '$TIMEZONE' || true"

# 6. Usuario de sistema y directorios
log_msg INFO "Creando usuario de sistema 'mybarber' y estructura de directorios..."
run_cmd "id -u mybarber >/dev/null 2>&1 || useradd --system --home '$INSTALL_DIR' --shell /usr/sbin/nologin mybarber"
run_cmd "mkdir -p '$INSTALL_DIR' '$INSTALL_DIR/uploads' '$INSTALL_DIR/data' '$BACKUP_DIR' /var/www/certbot"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
run_cmd "cp -r '$SCRIPT_DIR/'* '$INSTALL_DIR/' 2>/dev/null || true"
run_cmd "chown -R mybarber:mybarber '$INSTALL_DIR' '$BACKUP_DIR'"

# 7. Configurar PostgreSQL con usuario dedicado y secreto generado
DB_NAME="mybarber_prod"
DB_USER="mybarber_app"
DB_PASS=$(openssl rand -hex 24)
SESSION_SECRET=$(openssl rand -hex 32)

log_msg INFO "Configurando PostgreSQL ($DB_NAME) y Redis..."
if ! $DRY_RUN; then
  su - postgres -c "psql -tc \"SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'\" | grep -q 1 || psql -c \"CREATE USER $DB_USER WITH PASSWORD '$DB_PASS';\""
  su - postgres -c "psql -tc \"SELECT 1 FROM pg_database WHERE datname='$DB_NAME'\" | grep -q 1 || psql -c \"CREATE DATABASE $DB_NAME OWNER $DB_USER;\""
  su - postgres -c "psql -d $DB_NAME -f '$INSTALL_DIR/database/postgres_schema.sql'" >> "$LOG_FILE" 2>&1 || true
fi
run_cmd "systemctl enable --now redis-server postgresql php*-fpm || true"

# 8. Archivo .env seguro (permisos 600, sin registrar secretos en logs)
ENV_FILE="$INSTALL_DIR/.env"
if [[ ! -f "$ENV_FILE" ]] && ! $DRY_RUN; then
  cat > "$ENV_FILE" <<EOF
NODE_ENV=production
PORT=3000
PUBLIC_HTTPS_PORT=$HTTPS_PORT
APP_NAME="$APP_NAME"
APP_URL="$PUBLIC_URL"
SERVER_DOMAIN="$DOMAIN"
ADMIN_DOMAIN="$ADMIN_DOMAIN"
ADMIN_EMAIL="$ADMIN_EMAIL"
TZ="$TIMEZONE"
DATABASE_URL="postgresql://$DB_USER:$DB_PASS@127.0.0.1:5432/$DB_NAME"
REDIS_URL="redis://127.0.0.1:6379"
SESSION_SECRET="$SESSION_SECRET"
STORAGE_DRIVER="$STORAGE_MODE"
STRIPE_SECRET_KEY=""
STRIPE_WEBHOOK_SECRET=""
SMTP_HOST=""
SMTP_PORT="587"
SMTP_USER=""
SMTP_PASS=""
SMTP_FROM="no-reply@$DOMAIN"
SUPERADMIN_PASSCODE=""
EOF
  chown mybarber:mybarber "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  log_msg OK "Archivo .env generado con permisos 600 (secretos protegidos)."
fi

# 9. Dependencias y compilación de la aplicación
log_msg INFO "Instalando dependencias de aplicación y compilando..."
run_cmd "cd '$INSTALL_DIR' && (npm ci || npm install) && npm run build"
run_cmd "chown -R mybarber:mybarber '$INSTALL_DIR'"

# 10. Servicio systemd + Nginx + UFW + HTTPS
if ! $DRY_RUN; then
  cat > /etc/systemd/system/mybarber.service <<EOF
[Unit]
Description=MYBARBER SaaS & Marketplace Server ($DOMAIN)
After=network.target postgresql.service redis-server.service

[Service]
Type=simple
User=mybarber
WorkingDirectory=$INSTALL_DIR
EnvironmentFile=$ENV_FILE
ExecStart=$INSTALL_DIR/node_modules/.bin/tsx server.ts
Restart=always
RestartSec=5
StandardOutput=append:/var/log/mybarber-app.log
StandardError=append:/var/log/mybarber-error.log

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable --now mybarber.service
fi

log_msg INFO "Configurando Nginx para $DOMAIN (HTTPS puerto $HTTPS_PORT)..."
if ! $DRY_RUN; then
  if [[ "$HTTPS_PORT" == "443" ]]; then
    sed -e "s/mybarber.es/$DOMAIN/g" \
      "$INSTALL_DIR/deploy/nginx-mybarber.es.conf" > /etc/nginx/sites-available/mybarber.conf
  else
    sed -e "s/mybarber.es/$DOMAIN/g" \
      -e "s/listen 443 ssl/listen $HTTPS_PORT ssl/g" \
      -e "s/listen \[::\]:443 ssl/listen [::]:$HTTPS_PORT ssl/g" \
      -e 's|return 301 https://\$host\$request_uri;|return 301 https://\$host:'"$HTTPS_PORT"'\$request_uri;|g' \
      "$INSTALL_DIR/deploy/nginx-mybarber.es.conf" > /etc/nginx/sites-available/mybarber.conf
  fi

  # Si aún no existe certificado Let's Encrypt, generar certificado autofirmado SAN para LAN/HTTPS inmediato
  CERT_FULL="/etc/letsencrypt/live/$DOMAIN/fullchain.pem"
  CERT_KEY="/etc/letsencrypt/live/$DOMAIN/privkey.pem"
  if [[ ! -f "$CERT_FULL" || ! -f "$CERT_KEY" ]]; then
    mkdir -p /etc/nginx/ssl
    LAN_IP=$(hostname -I 2>/dev/null | awk '{print $1}' || true)
    SAN_LIST="DNS:$DOMAIN,DNS:localhost,IP:127.0.0.1"
    if [[ "$DOMAIN" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      SAN_LIST="DNS:localhost,IP:127.0.0.1,IP:$DOMAIN"
    elif [[ -n "$LAN_IP" && "$LAN_IP" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      SAN_LIST="$SAN_LIST,IP:$LAN_IP"
    fi
    openssl req -x509 -nodes -newkey rsa:2048 -days 825 \
      -keyout /etc/nginx/ssl/mybarber.key \
      -out /etc/nginx/ssl/mybarber.crt \
      -subj "/CN=$DOMAIN" \
      -addext "subjectAltName=$SAN_LIST" >> "$LOG_FILE" 2>&1
    chmod 600 /etc/nginx/ssl/mybarber.key
    sed -i \
      -e "s|$CERT_FULL|/etc/nginx/ssl/mybarber.crt|g" \
      -e "s|$CERT_KEY|/etc/nginx/ssl/mybarber.key|g" \
      /etc/nginx/sites-available/mybarber.conf
    log_msg WARN "Certificado TLS autofirmado LAN generado en /etc/nginx/ssl/mybarber.crt (SAN: $SAN_LIST)."
  fi
fi

run_cmd "ln -sf /etc/nginx/sites-available/mybarber.conf /etc/nginx/sites-enabled/mybarber.conf"
run_cmd "rm -f /etc/nginx/sites-enabled/default"
run_cmd "nginx -t && systemctl reload nginx"

log_msg INFO "Configurando firewall UFW (abriendo puerto HTTPS $HTTPS_PORT/tcp para LAN/WAN)..."
run_cmd "ufw allow OpenSSH && ufw allow 'Nginx Full' && ufw allow ${HTTPS_PORT}/tcp comment 'MYBARBER HTTPS LAN' && ufw --force enable"

if $ENABLE_HTTPS && ! $DRY_RUN && [[ ! "$DOMAIN" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] && [[ "$DOMAIN" == *.* ]] && [[ "$DOMAIN" != *.local ]]; then
  log_msg INFO "Intentando emisión opcional de certificado Let's Encrypt para $DOMAIN..."
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$ADMIN_EMAIL" || \
    log_msg WARN "Certbot no pudo completar ahora (normal en entornos solo LAN). Nginx sigue activo con TLS en el puerto $HTTPS_PORT."
fi

# 11. Cron de backups diarios y mantenimiento
if ! $DRY_RUN; then
  chmod +x "$INSTALL_DIR"/deploy/*.sh 2>/dev/null || true
  (crontab -l 2>/dev/null | grep -v "mybarber"; echo "0 3 * * * $INSTALL_DIR/deploy/backup.sh >> /var/log/mybarber-backup.log 2>&1"; echo "0 4 * * 0 $INSTALL_DIR/deploy/maintenance.sh >> /var/log/mybarber-maint.log 2>&1") | crontab -
fi

log_msg OK "=== Instalación de MYBARBER completada ==="
echo ""
echo "Resumen de instalación:"
echo "  URL Pública : $PUBLIC_URL"
echo "  Puerto HTTPS: $HTTPS_PORT (LAN/WAN vía Nginx -> 127.0.0.1:3000)"
echo "  API REST    : $PUBLIC_URL/api/v1"
echo "  Swagger UI  : $PUBLIC_URL/api-docs"
echo "  Directorio  : $INSTALL_DIR"
echo "  Registro    : $LOG_FILE"
echo "  Estado      : sudo $INSTALL_DIR/deploy/status.sh"
