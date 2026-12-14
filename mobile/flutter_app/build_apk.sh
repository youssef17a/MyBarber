#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "$0")"

SERVER_HOST="${SERVER_DOMAIN:-mybarber.es}"
PORT="${HTTPS_PORT:-443}"
if [[ "$PORT" == "443" ]]; then
  API_URL="${API_BASE_URL:-https://${SERVER_HOST}/api/v1}"
else
  API_URL="${API_BASE_URL:-https://${SERVER_HOST}:${PORT}/api/v1}"
fi

if ! command -v flutter >/dev/null 2>&1; then
  echo "Error: Flutter SDK no está instalado en este equipo." >&2
  echo "Instala Flutter y Android Studio / Android SDK primero: https://docs.flutter.dev/get-started/install" >&2
  exit 1
fi

if [[ ! -d android ]]; then
  echo "Generando proyecto Android nativo..."
  flutter create --platforms=android --org es.mybarber --project-name mybarber_mobile .
fi

echo "Instalando paquetes Dart..."
flutter pub get

echo "Compilando APK Release conectada a ${API_URL} ..."
flutter build apk --release \
  --dart-define=SERVER_DOMAIN="${SERVER_HOST}" \
  --dart-define=HTTPS_PORT="${PORT}" \
  --dart-define=API_BASE_URL="${API_URL}"

echo ""
echo "APK generada en:"
echo "  mobile/flutter_app/build/app/outputs/flutter-apk/app-release.apk"
