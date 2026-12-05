#!/bin/sh
# Builds com.ghostnode.style.sylvanclub.tar for installation in the WoltLab ACP (Packages → Upload package).
set -e
cd "$(dirname "$0")/com.ghostnode.style.sylvanclub"
tmp=$(mktemp -d)
# style.tar = what the style PIP imports (style.xml, variables.xml, preview images)
tar -cf "$tmp/style.tar" -C style style.xml variables.xml preview.png preview@2x.png
cp package.xml templateListener.xml "$tmp/"
mkdir -p "$tmp/language" && cp language/*.xml "$tmp/language/"
(cd "$tmp" && tar -cf - *) > ../com.ghostnode.style.sylvanclub.tar   # ohne „./“ vor den Namen – WoltLab sucht genau „package.xml“
rm -rf "$tmp"
echo "built: $(cd .. && pwd)/com.ghostnode.style.sylvanclub.tar"
