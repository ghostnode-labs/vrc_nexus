#!/usr/bin/env bash
# 9.6: EINE signierte Prüfsummenliste „VRC-Nexus-<Version>-signaturen.json“ am Release ergänzen (nur CI).
#
#   UPDATE_SIGNING_KEY=… GH_TOKEN=… REPO=owner/name  scripts/siglist-publish.sh <Tag> <Version> teil1.json teil2.json …
#
# Ablauf: vorhandene Liste vom Release holen → mit den Teil-Listen dieses Laufs zusammenführen (update-sign.js prüft die alte
# Liste mit dem eingebauten öffentlichen Schlüssel, eine manipulierte Liste bricht ab) → einmal signieren → hochladen →
# nach kurzer Pause erneut laden und kontrollieren, dass alle eigenen Einträge drinstehen (sonst bis zu 5 Versuche).
# Beide Release-Workflows rufen das in einem Job mit derselben concurrency-Gruppe auf, damit nie zwei gleichzeitig schreiben.
set -euo pipefail
TAG="$1"; VER="$2"; shift 2
PIECES=()
for p in "$@"; do [ -s "$p" ] && PIECES+=("$p"); done
if [ ${#PIECES[@]} -eq 0 ]; then echo "::warning::Keine Teil-Listen – Signaturliste bleibt unverändert."; exit 0; fi
: "${REPO:?REPO fehlt}"
NAME="VRC-Nexus-$VER-signaturen.json"
SIGN="$(cd "$(dirname "$0")" && pwd)/update-sign.js"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
fetch_list() {   # $1 = Zielordner; Exit 0 nur, wenn die Liste am Release hängt und geladen wurde
  rm -rf "$1"; mkdir -p "$1"
  gh release view "$TAG" -R "$REPO" --json assets -q '.assets[].name' | grep -qxF "$NAME" || return 1
  gh release download "$TAG" -R "$REPO" -p "$NAME" -D "$1" --clobber
}
for attempt in 1 2 3 4 5; do
  MERGE=()
  if fetch_list "$WORK/old"; then MERGE=(--merge "$WORK/old/$NAME"); fi
  node "$SIGN" --list --version "$VER" --out "$WORK/$NAME" "${MERGE[@]}" "${PIECES[@]}"
  gh release upload "$TAG" -R "$REPO" --clobber "$WORK/$NAME"
  sleep "${SIGLIST_WAIT:-20}"
  if fetch_list "$WORK/check" && node "$SIGN" --list-has "$WORK/check/$NAME" --version "$VER" "${PIECES[@]}"; then
    echo "✔ $NAME ist aktuell (Versuch $attempt)."
    exit 0
  fi
  echo "ℹ Liste wurde zwischendurch ersetzt – führe erneut zusammen."
  [ "${SIGLIST_WAIT:-20}" = 0 ] || sleep $(( (RANDOM % 20) + 10 ))
done
echo "::error::$NAME konnte nicht vollständig aktualisiert werden."
exit 1
