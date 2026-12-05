#!/bin/sh
# Builds com.ghostnode.vrcnexus.tar for installation in the WoltLab ACP (Packages → Upload package).
set -e
cd "$(dirname "$0")/com.ghostnode.vrcnexus"
tmp=$(mktemp -d)
(cd files && tar -cf "$tmp/files.tar" *)
(cd templates && tar -cf "$tmp/templates.tar" *)
cp package.xml bbcode.xml option.xml userOption.xml userMenu.xml page.xml objectType.xml box.xml cronjob.xml "$tmp/"
cp templateListenerLogin.xml eventListenerLogin.xml "$tmp/"   # 1.2.0: Mit GhostNode anmelden
cp templateListenerMarker.xml eventListenerMarker.xml "$tmp/"   # 1.3.0: GhostNode-Markierung im Beitrag
mkdir -p "$tmp/language" && cp language/*.xml "$tmp/language/"
(cd "$tmp" && tar -cf - *) > ../com.ghostnode.vrcnexus.tar   # ohne „./“ vor den Namen – WoltLab sucht genau „package.xml“
rm -rf "$tmp"
echo "built: $(cd .. && pwd)/com.ghostnode.vrcnexus.tar"
