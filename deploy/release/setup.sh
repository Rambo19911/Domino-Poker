#!/usr/bin/env bash
# Gives the server the release layout. Runs on the server as root; setup-remote.sh brings
# it there together with the files it installs. Every step looks at what is there, so it can
# be run again at any time: after a broken connection, or to install a newer updater.
#
#   setup.sh                 /opt/domino-poker as one flat directory -> releases/<v> + current
#   setup.sh --back          the way back, while the flat files are still there
#   setup.sh --remove-flat   deletes the flat files; after that there is no way back
set -euo pipefail

root=/opt/domino-poker
source_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# Outside $root: these files are put back as root, so the user `domino` must not reach them.
backup=/var/backups/domino-poker-setup
sudoers=/etc/sudoers.d/domino-updater
services=(domino-poker domino-web domino-admin)

say() { printf '%s\n' "$*"; }
die() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

status_of() { curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$1" || true; }
served_version() {
  curl -s --max-time 5 http://127.0.0.1:4000/update/status | sed -nE 's/.*"version": *"([0-9.]+)".*/\1/p' || true
}

wait_until_up() {
  local expected="$1"
  for _ in $(seq 1 60); do
    if [ "$(status_of http://127.0.0.1:4000/health)" = 200 ] &&
      [ "$(status_of http://127.0.0.1:3000/)" = 200 ] &&
      { [ -z "$expected" ] || [ "$(served_version)" = "$expected" ]; }; then
      return 0
    fi
    sleep 1
  done
  return 1
}

check_server() {
  [ "$(id -u)" -eq 0 ] || die "run this as root"
  [ -s "$root/.env" ] || die "$root/.env does not exist"
  id domino >/dev/null 2>&1 || die "the user 'domino' does not exist"
  local tool
  for tool in node sudo visudo curl flock; do
    command -v "$tool" >/dev/null || die "$tool is not installed"
  done
  [ "$(node -p 'Number(process.versions.node.split(".")[0]) >= 24')" = true ] || die "Node 24 or newer is needed"
}

# --- setup ---------------------------------------------------------------------

# The files get a second name in releases/<v>: nothing moves, so the running site does not
# notice, no space is used, and the flat layout stays complete as the way back.
flat_to_release() {
  if [ -L "$root/current" ]; then return; fi
  local version name
  version="$(tr -d '[:space:]' <"$root/VERSION")"
  [[ "$version" =~ ^[0-9]{1,4}\.[0-9]{1,4}$ ]] || die "$root/VERSION is not a version"
  # Without it the server never says "ready", and no release would ever be put on.
  [ "$(served_version)" = "$version" ] ||
    die "the running server does not answer /update/status with $version. Deploy a version that has the update service the old way first."

  say "releases/$version from the flat files"
  mkdir -p "$backup"
  chmod 700 "$backup"
  for name in "${services[@]}"; do cp -a "/etc/systemd/system/$name.service" "$backup/"; done

  rm -rf "$root/releases"
  mkdir -p "$root/releases/$version.tmp"
  (
    cd "$root"
    find . -mindepth 1 -maxdepth 1 \
      ! -name releases ! -name update ! -name updater ! -name '.env' ! -name '.env.*' ! -name data ! -name logs \
      -exec cp -al -t "releases/$version.tmp" {} +
    cd "releases/$version.tmp"
    for name in .env logs data; do ln -s "../../$name" "$name"; done
    (cd apps/web/.next/static && find . -type f -printf '%P\n') >apps/web/.next/own-static-files.txt
  )
  mv -T "$root/releases/$version.tmp" "$root/releases/$version"
  chown -hR domino:domino "$root/releases"
  ln -s "releases/$version" "$root/current"
}

directories() {
  mkdir -p "$root/update" "$root/logs" "$root/data"
  chown domino:domino "$root/update" "$root/logs" "$root/data" "$root/releases"
  chown -h domino:domino "$root/current"
  # `domino` flips `current`, so it may write here. The sticky bit keeps it from replacing
  # what belongs to root: updater/ is run by root too.
  chown root:domino "$root"
  chmod 1775 "$root"
  # In such a directory Linux lets nobody, not even root, append to a file of another user
  # (fs.protected_regular), so .env belongs to root; the game server only reads it.
  chown root:domino "$root/.env"
  chmod 640 "$root/.env"
}

install_updater() {
  rm -rf "$root/updater.new"
  mkdir "$root/updater.new"
  cp -r "$source_dir/tools/updater/src" "$source_dir/tools/updater/package.json" "$root/updater.new/"
  cat >"$root/updater.new/updater" <<'WRAPPER'
#!/bin/sh
# updater enqueue|cancel|rollback|status, always as the user the updater runs as.
cd /opt/domino-poker/updater || exit 1
if [ "$(id -un)" = domino ]; then exec /usr/bin/env node src/cli.ts "$@"; fi
exec runuser -u domino -- /usr/bin/env node src/cli.ts "$@"
WRAPPER
  chown -R root:root "$root/updater.new"
  chmod -R u=rwX,go=rX "$root/updater.new"
  chmod 755 "$root/updater.new/updater"
  rm -rf "$root/updater"
  mv -T "$root/updater.new" "$root/updater"
}

# One command, word for word as tools/updater/src/system.ts calls it.
allow_restart() {
  local new
  new="$(mktemp)"
  printf 'domino ALL=(root) NOPASSWD: /usr/bin/systemctl restart %s\n' "${services[*]}" >"$new"
  visudo -c -q -f "$new" || die "the sudoers line is not valid"
  install -o root -g root -m 440 "$new" "$sudoers"
  rm -f "$new"
  visudo -c -q || {
    rm -f "$sudoers"
    die "the sudoers files are not valid together; the new one was removed"
  }
}

set_update_dir() {
  if grep -q '^UPDATE_DIR=' "$root/.env"; then return; fi
  if [ -n "$(tail -c 1 "$root/.env")" ]; then echo >>"$root/.env"; fi
  echo "UPDATE_DIR=$root/update" >>"$root/.env"
}

runs_from_release() {
  local pid
  pid="$(systemctl show --property MainPID --value "$1")"
  [ "$pid" != 0 ] && [[ "$(readlink "/proc/$pid/cwd")" == "$root/releases/"* ]]
}

start_from_release() {
  local name version restart=0
  for name in "${services[@]}" domino-updater; do
    install -o root -g root -m 644 "$source_dir/deploy/$name.service" "/etc/systemd/system/$name.service"
  done
  systemctl daemon-reload
  for name in "${services[@]}"; do runs_from_release "$name" || restart=1; done
  if [ "$restart" -eq 1 ]; then
    version="$(basename "$(readlink "$root/current")")"
    say "restarting the services from releases/$version"
    systemctl restart "${services[@]}"
    if ! wait_until_up "$version"; then
      printf 'ERROR: %s does not come up from releases/; going back\n' "$version" >&2
      back
      exit 1
    fi
  fi
  systemctl enable --quiet domino-updater
  systemctl restart domino-updater
}

setup() {
  flat_to_release
  directories
  install_updater
  allow_restart
  set_update_dir
  start_from_release
  if [ -f /etc/caddy/Caddyfile ] && ! grep -q '/update/' /etc/caddy/Caddyfile; then
    say "NOTE: /etc/caddy/Caddyfile has no /update/* route yet (deploy/release/README.md)."
  fi
  say "Done."
  "$root/updater/updater" status
}

# --- the way back ----------------------------------------------------------------

back() {
  [ -f "$root/apps/server/dist/index.js" ] || die "the flat files are gone; use 'updater rollback'"
  [ -f "$backup/domino-poker.service" ] || die "$backup has no units to put back"
  systemctl disable --now --quiet domino-updater 2>/dev/null || true
  rm -f /etc/systemd/system/domino-updater.service "$sudoers"
  cp -a "$backup"/*.service /etc/systemd/system/
  sed -i '/^UPDATE_DIR=/d' "$root/.env"
  systemctl daemon-reload
  systemctl restart "${services[@]}"
  wait_until_up "" || die "the services do not come up from the flat layout either (journalctl -u domino-poker)"
  rm -rf "$root/current" "$root/releases" "$root/update" "$root/updater" "$root/updater.new"
  chown domino:domino "$root" "$root/.env"
  chmod 755 "$root"
  say "The flat layout runs again: $(tr -d '[:space:]' <"$root/VERSION")."
}

remove_flat() {
  [ -L "$root/current" ] || die "there are no releases yet"
  local name
  for name in "${services[@]}"; do runs_from_release "$name" || die "$name does not run from releases/"; done
  find "$root" -mindepth 1 -maxdepth 1 \
    ! -name releases ! -name current ! -name update ! -name updater ! -name '.env' ! -name '.env.*' ! -name data ! -name logs \
    -exec rm -rf {} +
  say "The flat files are deleted; from now on 'updater rollback' is the way back."
}

check_server
case "${1:-}" in
  '') setup ;;
  --back) back ;;
  --remove-flat) remove_flat ;;
  *) die "unknown option '$1' (known: --back, --remove-flat)" ;;
esac
