#!/usr/bin/env bash
# 9.6: prüft, dass eine APK signiert ist und – wenn der feste Schlüssel bereitsteht (NEXUS_KEYSTORE, aus dem Secret
# ANDROID_KEYSTORE_B64) – genau mit diesem Zertifikat. Sonst ließe sich das Update nicht über die installierte App installieren.
#   tools/check-apk-cert.sh <apk>
# Gibt nur Zertifikats-Fingerabdrücke aus (öffentlich), nie Schlüssel oder Passwörter.
set -euo pipefail
APK="$1"
test -f "$APK" || { echo "::error::$APK fehlt (unsigniert gebaut?)"; exit 1; }
AS=$(ls "${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/nonexistent}}"/build-tools/*/apksigner 2>/dev/null | sort -V | tail -n1 || true)
if [ -n "$AS" ]; then
  GOT=$("$AS" verify --print-certs "$APK" | grep -m1 'certificate SHA-256 digest' | awk '{print $NF}')
else
  GOT=$(keytool -printcert -jarfile "$APK" | grep -m1 'SHA256:' | awk '{print $2}')
fi
GOT=$(printf '%s' "$GOT" | tr -d ':' | tr 'A-F' 'a-f')
echo "$(basename "$APK") – Zertifikat SHA-256: $GOT"
[ -n "$GOT" ] || { echo "::error::$APK ist nicht signiert"; exit 1; }
if [ -n "${NEXUS_KEYSTORE:-}" ]; then
  WANT=$(keytool -list -v -keystore "$NEXUS_KEYSTORE" -storepass android -alias androiddebugkey | grep -m1 'SHA256:' | awk '{print $2}' | tr -d ':' | tr 'A-F' 'a-f')
  echo "Erwartet (fester Schlüssel):        $WANT"
  [ "$GOT" = "$WANT" ] || { echo "::error::$APK ist nicht mit dem festen Schlüssel signiert"; exit 1; }
else
  echo "::warning::Kein fester Schlüssel bereitgestellt – $(basename "$APK") lässt sich nicht über eine ältere Version installieren."
fi
