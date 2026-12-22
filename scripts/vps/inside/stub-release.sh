#!/bin/bash
# TEST ONLY: stub-release.sh <directory> <version> [broken|slow-stop|slow-start]
set -euo pipefail
mkdir -p "$1"/apps/{server/dist,admin,web/.next/static/chunks} "$1/node_modules/.bin"
cd "$1"
echo "$2" >VERSION
echo "${3:-good}" >behaviour
echo '{"type":"module"}' >package.json
cp /srv/test/stub-server.mjs apps/server/dist/index.js
cp /srv/test/stub-next.mjs node_modules/.bin/next
chmod +x node_modules/.bin/next
echo "chunk of $2" >"apps/web/.next/static/chunks/$2.js"
echo "chunks/$2.js" >apps/web/.next/own-static-files.txt
chown -R domino:domino .
