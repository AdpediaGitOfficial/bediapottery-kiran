#!/usr/bin/env bash
# Bedia dashboard v2: safe release switch for an Nginx server.
#
#   sudo SITE_ROOT=/var/www/dashboard ./deploy-nginx.sh status
#   sudo SITE_ROOT=/var/www/dashboard ./deploy-nginx.sh deploy ./bedia-dashboard-v2-YYYYMMDD.zip
#   sudo SITE_ROOT=/var/www/dashboard ./deploy-nginx.sh rollback
#
# SITE_ROOT = the exact folder Nginx serves for the dashboard (the `root` line in its server block). REQUIRED, no default.
# What it does: unzips into its own new folder (never over the old files), checks every file's checksum, keeps the old
# version, makes SITE_ROOT point at the new one, runs `nginx -t`, reloads Nginx. If `nginx -t` fails it puts the old one back.
# It changes nothing outside SITE_ROOT and the releases folder. It never touches the API, the database or other sites.
set -euo pipefail

: "${SITE_ROOT:?Set SITE_ROOT to the folder Nginx serves, e.g. SITE_ROOT=/var/www/dashboard}"
SITE_ROOT="${SITE_ROOT%/}"
RELEASES="${RELEASES:-$SITE_ROOT.releases}"
NGINX_TEST="${NGINX_TEST:-nginx -t}"
NGINX_RELOAD="${NGINX_RELOAD:-systemctl reload nginx}"
STAMP="$(date +%Y%m%d-%H%M%S)"

sha_check() { if command -v sha256sum >/dev/null; then sha256sum -c "$1" >/dev/null; else shasum -a 256 -c "$1" >/dev/null; fi; }
point_to() { # point SITE_ROOT at folder $1 (a symlink swap)
  ln -sfn "$1" "$SITE_ROOT.new"
  if ! mv -Tf "$SITE_ROOT.new" "$SITE_ROOT" 2>/dev/null; then rm -f "$SITE_ROOT.new"; ln -sfn "$1" "$SITE_ROOT"; fi
}
reload() {
  if ! $NGINX_TEST; then echo "nginx -t FAILED. Putting the previous version back." >&2; return 1; fi
  $NGINX_RELOAD
}

cmd="${1:-}"
case "$cmd" in
  status)
    if [ -L "$SITE_ROOT" ]; then echo "SITE_ROOT is a symlink -> $(readlink -f "$SITE_ROOT")"; elif [ -d "$SITE_ROOT" ]; then echo "SITE_ROOT is a normal folder (the old dashboard, not switched yet)"; else echo "SITE_ROOT does not exist"; fi
    echo "Releases:"; ls -1 "$RELEASES" 2>/dev/null || echo "  (none yet)"
    if [ -f "$RELEASES/.previous" ]; then echo "Previous version: $(cat "$RELEASES/.previous")"; fi
    ;;
  deploy)
    zip="${2:?Usage: deploy <path-to-zip>}"; [ -f "$zip" ] || { echo "Zip not found: $zip" >&2; exit 1; }
    [ -e "$SITE_ROOT" ] || { echo "SITE_ROOT ($SITE_ROOT) does not exist. Check the path against the 'root' line in the Nginx config." >&2; exit 1; }
    tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
    unzip -q "$zip" -d "$tmp"
    src="$tmp/bedia-dashboard-v2"
    [ -f "$src/site/index.html" ] || { echo "Not a valid release: site/index.html missing" >&2; exit 1; }
    ( cd "$src/site" && sha_check ../CHECKSUMS.txt ) || { echo "Checksum mismatch: the zip is damaged. Upload it again." >&2; exit 1; }
    echo "Checksums OK."
    mkdir -p "$RELEASES"
    new="$RELEASES/v2-$STAMP"; mkdir "$new"; cp -a "$src/site/." "$new/"
    if [ -L "$SITE_ROOT" ]; then prev="$(readlink -f "$SITE_ROOT")"
    else prev="$RELEASES/previous-$STAMP"; mv "$SITE_ROOT" "$prev"; fi   # old dashboard kept intact as the backup
    echo "$prev" > "$RELEASES/.previous"
    point_to "$new"
    if ! reload; then point_to "$prev"; exit 1; fi
    echo "Done. Live version: $new"
    echo "Previous (rollback target): $prev"
    ;;
  rollback)
    [ -f "$RELEASES/.previous" ] || { echo "No previous version recorded." >&2; exit 1; }
    prev="$(cat "$RELEASES/.previous")"; [ -d "$prev" ] || { echo "Previous folder is missing: $prev" >&2; exit 1; }
    cur="$(readlink -f "$SITE_ROOT")"
    point_to "$prev"; reload
    echo "$cur" > "$RELEASES/.previous"
    echo "Rolled back to $prev (run rollback again to go forward to $cur)."
    ;;
  *) echo "Usage: SITE_ROOT=/path $0 status | deploy <zip> | rollback" >&2; exit 2 ;;
esac
