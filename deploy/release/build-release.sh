#!/usr/bin/env bash
# Builds a release on the server, beside the one that runs. deploy.sh sends this script
# over ssh; nothing here touches `current` or the services.
#
#   check <version>            may this server take this release?
#   prepare <version>          an empty releases/<version>.tmp for the upload
#   build <version> <ws url>   builds it and renames it to releases/<version>
set -euo pipefail

root=/opt/domino-poker
# A build needs about 1 GB; a full disk would also stop PostgreSQL.
free_kb_needed=$((3 * 1024 * 1024))

die() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

env_has() { grep -qE "^$1[[:space:]]*\$" "$root/.env"; }

# Only verdicts are printed, never a value from .env.
check_env() {
  [ -s "$root/.env" ] || die "$root/.env does not exist or is empty"
  local failed=0
  wrong() {
    printf 'ERROR: .env: %s\n' "$*" >&2
    failed=1
  }
  env_has 'NODE_ENV=production' || wrong "NODE_ENV is not 'production'"
  env_has 'DATABASE_URL=postgres(ql)?://.*' || wrong "DATABASE_URL is not PostgreSQL"
  # The server may listen locally only (behind Caddy), and then it must trust the proxy:
  # otherwise all players look like one address and the limits per address hit everybody.
  env_has 'SERVER_HOST=127\.0\.0\.1' || wrong "SERVER_HOST is not the loopback address (the server would be open to the internet)"
  env_has 'TRUST_PROXY=true' || wrong "TRUST_PROXY is not 'true'"
  if env_has 'TOURNAMENT_MODE=on'; then wrong "TOURNAMENT_MODE is 'on': the tournament is not approved for the public"; fi
  # The web client is built with these two on (see web_flags below), so the server must have them too.
  env_has 'CUP_MODE=on' || wrong "CUP_MODE is not 'on' (the web client is built with the cup)"
  env_has 'CLASSIC_MODE=on' || wrong "CLASSIC_MODE is not 'on' (the web client is built with Classic Domino)"
  if env_has 'CLASSIC_FIVES=on' && ! env_has 'CLASSIC_MODE=on'; then wrong "CLASSIC_FIVES is 'on' without CLASSIC_MODE=on: All Fives is a game of Classic Domino's"; fi
  # With another value the server does not start, or runs All Fives beside a web client without it.
  if grep -E '^[[:space:]]*CLASSIC_FIVES[[:space:]]*=' "$root/.env" | grep -qvE '^CLASSIC_FIVES=(on|off)?[[:space:]]*$'; then
    wrong "CLASSIC_FIVES is neither 'on' nor 'off', written exactly so: the server would not start, or the web client would lack the game"
  fi
  env_has "UPDATE_DIR=$root/update" || wrong "UPDATE_DIR is not $root/update (run setup.sh)"
  [ "$failed" -eq 0 ] || exit 1
}

running_version() { basename "$(readlink "$root/current")"; }

waiting_version() {
  sed -nE 's/^ *"version": *"([0-9.]+)".*/\1/p' "$root/update/pending.json" 2>/dev/null || true
}

refuse_used_version() {
  local version="$1"
  if [ "$version" = "$(running_version)" ]; then die "$version already runs: is the local VERSION behind the server?"; fi
  if [ "$version" = "$(waiting_version)" ]; then die "$version already waits: is the local VERSION behind the server?"; fi
}

check() {
  [ -L "$root/current" ] || die "this server has no releases yet: run deploy/release/setup-remote.sh once (deploy/release/README.md)"
  check_env
  refuse_used_version "$1"
  systemctl is-active --quiet domino-updater || die "domino-updater does not run, nobody would put the release on (journalctl -u domino-updater)"
  local free
  free="$(df --output=avail "$root" | tail -n 1)"
  [ "$free" -ge "$free_kb_needed" ] || die "only $((free / 1024)) MB free on the disk"
  echo "The server is ready for $1 (running: $(running_version))."
}

# One build at a time, also when an earlier connection broke and its build still runs.
alone() {
  exec 9>/run/lock/domino-build.lock
  flock -n 9 || die "another build is running on the server"
}

prepare() {
  alone
  refuse_used_version "$1"
  # What a failed deployment left: such a version was never committed.
  rm -rf "$root/releases/$1" "$root"/releases/*.tmp
  mkdir "$root/releases/$1.tmp"
}

# What must outlive a release stays in $root; the server finds it from its working directory.
link_lasting() {
  local name
  for name in .env logs data; do
    rm -rf "./$name"
    ln -s "../../$name" "$name"
  done
}

# Hard links to the running release's packages when nothing changed in them: seconds
# instead of minutes, and no disk space.
install_packages() {
  if ! cmp -s package-lock.json "$root/current/package-lock.json"; then
    echo "package-lock.json changed: npm ci"
    npm ci --no-audit --no-fund
    return
  fi
  echo "package-lock.json is the same: linking the packages of $(running_version)"
  local directory
  while IFS= read -r -d '' directory; do
    mkdir -p "$(dirname "$directory")"
    cp -al "$root/current/$directory" "$directory"
  done < <(cd "$root/current/" && find . -name .next -prune -o -name node_modules -type d -prune -print0)
}

# Flags of the web client, fixed when it is built. All are written out, so that the
# build does not depend on what happens to lie around.
web_flags() {
  printf 'NEXT_PUBLIC_MP_WS_URL=%s\n' "$1"
  printf 'NEXT_PUBLIC_TOURNAMENT_MODE=off\n'
  printf 'NEXT_PUBLIC_TOURNAMENT_FIXTURES=off\n'
  # The server's side of these two is CUP_MODE and CLASSIC_MODE in .env.
  printf 'NEXT_PUBLIC_CUP_MODE=on\n'
  printf 'NEXT_PUBLIC_CLASSIC_MODE=on\n'
  # All Fives is seen when the server's .env has it on, and only then.
  if env_has 'CLASSIC_FIVES=on'; then printf 'NEXT_PUBLIC_CLASSIC_FIVES=on\n'; fi
}

build() {
  local version="$1" ws_url="$2"
  alone
  cd "$root/releases/$version.tmp"
  [ "$(tr -d '[:space:]' <VERSION)" = "$version" ] || die "the upload is not $version"
  link_lasting

  web_flags "$ws_url" >apps/web/.env.production

  install_packages
  npm run build --workspace packages/ai_bot/packages/engine
  npm run build --workspace packages/ai_bot/packages/ai
  npm run build --workspace packages/core
  npm run build --workspace packages/shared
  npm run build --workspace packages/analyst
  npm run build --workspace apps/server
  npm run build --workspace apps/web
  # The admin portal and its API have the same origin, so its API address is empty.
  NEXT_PUBLIC_ADMIN_API_BASE='' npm run build --workspace apps/admin

  # The updater gives these files to the release that comes next (tools/updater/src/releases.ts).
  (cd apps/web/.next/static && find . -type f -printf '%P\n') >apps/web/.next/own-static-files.txt

  # -h: the links above lead out of the release, and .env must keep its owner.
  chown -hR domino:domino .
  mv -T "$root/releases/$version.tmp" "$root/releases/$version"
  echo "Built releases/$version."
}

# The script arrives on standard input, so it is read to its end before anything runs, and
# nothing it starts may read from there.
command="${1:-}"
version="${2:-}"
[[ "$version" =~ ^[0-9]{1,4}\.[0-9]{1,4}$ ]] || die "usage: build-release.sh check|prepare|build <version> [ws url]"
case "$command" in
  check) check "$version" </dev/null ;;
  prepare) prepare "$version" </dev/null ;;
  build)
    # The running site goes first.
    renice -n 10 $$ >/dev/null
    build "$version" "$3" </dev/null
    ;;
  *) die "unknown command '$command'" ;;
esac
exit
