#!/usr/bin/env bash
# Produce the same Composer-complete shared-hosting bundle locally and in CI.
set -euo pipefail
out=${1:?Usage: bash tools/build-release.sh /absolute/path/lifeos-v2.0.0.zip}
case "$out" in /*.zip) ;; *) echo 'Use an absolute .zip output path.' >&2; exit 1 ;; esac
[[ ! -e "$out" ]] || { echo "Refusing to overwrite: $out" >&2; exit 1; }
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
cd "$(dirname "$0")/.."
git archive --format=tar HEAD | tar -xf - -C "$stage"
npm ci --prefix "$stage/frontend" --no-audit --no-fund
npm run build --prefix "$stage/frontend"
test -s "$stage/public_html/assets/vue/assistant-chat-pilot.mjs"
test -s "$stage/public_html/assets/vue/login.mjs"
test -s "$stage/public_html/assets/vue/shared-note.mjs"
test -s "$stage/public_html/shared-note.html"
test -s "$stage/public_html/assets/shared-note.css"
test -s "$stage/public_html/assets/vue-spa/entry.js"
rm -rf -- "$stage/frontend"
composer install --working-dir="$stage/laravel" --no-dev --no-interaction --prefer-dist --optimize-autoloader --no-progress
composer check-platform-reqs --working-dir="$stage/laravel" --no-dev
mkdir -p "$stage"/laravel/bootstrap/cache "$stage"/laravel/storage/framework/{cache,sessions,views} "$stage"/laravel/storage/logs
(cd "$stage" && zip -qr "$out" .)
