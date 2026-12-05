# MYBARBER — Plataforma SaaS y Marketplace de Barberías

**Dominio del servidor configurado:** `amrani09.ddns.net` (`https://amrani09.ddns.net`)

## Arquitectura
- **Web Pública, Portal Cliente y Paneles Multi-Rol:** React + TypeScript + Tailwind CSS
- **Backend y API Centralizada REST:** Express + TypeScript (`/api/v1/*`) + OpenAPI/Swagger (`/api-docs`)
- **Base de Datos:** SQLite nativo en runtime de desarrollo/preview (`data/mybarber.db`) y esquema completo PostgreSQL normalizado multi-tenant (`database/postgres_schema.sql`) para producción Ubuntu
- **Despliegue Ubuntu Server LTS:** `install.sh` + scripts operativos en `deploy/` + configuración Nginx para `amrani09.ddns.net`
- **Apps Móviles (Android / iOS):** Proyecto Flutter (`mobile/flutter_app/`) conectado a `https://amrani09.ddns.net/api/v1`

## Instalación desde cero en Ubuntu Server LTS
1. Apuntar el registro DNS de `amrani09.ddns.net` a la IP pública del servidor Ubuntu.
2. Clonar el proyecto y ejecutar:
   ```bash
   chmod +x install.sh
   sudo ./install.sh --domain amrani09.ddns.net --email tu-correo@ejemplo.com
   ```
3. Para validar requisitos sin instalar: `sudo ./install.sh --check`
4. Para simular sin aplicar cambios: `sudo ./install.sh --dry-run`

## Scripts de Operación (`deploy/`)
- `deploy/status.sh` — Estado de Nginx, PostgreSQL, Redis, MYBARBER y disco.
- `deploy/backup.sh` — Copia verificada de BD, `/uploads` y `.env` con retención de 14 días.
- `deploy/restore.sh <archivo.tar.gz>` — Restauración controlada de copias.
- `deploy/update.sh` — Actualización con backup previo y rollback automático si falla el healthcheck.
- `deploy/repair.sh` — Reparación de permisos y reinicio de servicios.
- `deploy/maintenance.sh` — Limpieza de logs, `VACUUM ANALYZE` y caducidad de reservas pendientes.
- `deploy/healthcheck.sh` — Comprobación HTTP `/api/v1/health`.
- `deploy/uninstall.sh` — Desinstalación controlada sin borrar datos salvo `--purge-data`.

## Variables de Entorno (.env)
Configurar `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` y parámetros SMTP en `.env` o desde el panel de Superadministrador. Nunca guardar secretos en el código fuente.
