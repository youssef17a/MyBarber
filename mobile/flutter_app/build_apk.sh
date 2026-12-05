#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "$0")"

if ! command -v flutter >/dev/null 2>&1; then
  echo "Error: Flutter SDK no está instalado en este equipo." >&2
  echo "Instala Flutter y Android Studio / Android SDK primero: https://docs.flutter.dev/get-started/install" >&2
  exit 1
fi

if [[ ! -d android ]]; then
  echo "Generando proyecto Android nativo..."
  flutter create --platforms=android --org net.ddns.amrani09 --project-name mybarber_mobile .
fi

echo "Instalando paquetes Dart..."
flutter pub get

echo "Compilando APK Release conectada a https://amrani09.ddns.net/api/v1 ..."
flutter build apk --release \
  --dart-define=SERVER_DOMAIN=amrani09.ddns.net \
  --dart-define=API_BASE_URL=https://amrani09.ddns.net/api/v1

echo ""
echo "APK generada en:"
echo "  mobile/flutter_app/build/app/outputs/flutter-apk/app-release.apk"
