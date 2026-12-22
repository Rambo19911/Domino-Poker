#!/usr/bin/env bash
# Builds a new version on the server and queues it. The site keeps running meanwhile; the
# server restarts when nobody plays (deploy/release/README.md).
#
#   bash deploy/release/deploy.sh              the next version
#   bash deploy/release/deploy.sh --now        an emergency: players get two minutes
#   bash deploy/release/deploy.sh --no-notes   on purpose without release notes
#   bash deploy/release/deploy.sh --rollback   back to the version before; builds nothing
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

updater=/opt/domino-poker/updater/updater
notes_script=scripts/release-notes.ts
start="" # the commit this deployment began from
staged=0 # 1: the index holds the release
# Not needed on the server.
left_out=(':(exclude)Screenshots' ':(exclude)deploy/docker*' ':(exclude)deploy/Dockerfile.web'
  ':(exclude)deploy/Caddyfile.docker' ':(exclude)deploy/DOCKER.md' ':(exclude)scripts/cup' ':(exclude)scripts/vps')

main() {
  local emergency="" notes=1 rollback=0 argument
  for argument in "$@"; do
    case "$argument" in
      --now) emergency="--emergency" ;;
      --no-notes) notes=0 ;;
      --rollback) rollback=1 ;;
      *) die "unknown option '$argument' (known: --now, --rollback, --no-notes)" ;;
    esac
  done
  cd "$repo_dir"
  load_target

  if [ "$rollback" -eq 1 ]; then
    [ $# -eq 1 ] || die "--rollback goes alone"
    on_server "$updater rollback"
    watch
    return
  fi
  deploy "$emergency" "$notes"
}

# 8.3 -> 8.4, 8.9 -> 9.0
next_version() {
  local major minor
  IFS=. read -r major minor < <(tr -d '[:space:]' <VERSION && echo)
  [[ "$major" =~ ^[0-9]+$ && "$minor" =~ ^[0-9]+$ ]] || die "VERSION is not a version"
  if [ "$minor" -ge 9 ]; then echo "$((major + 1)).0"; else echo "$major.$((minor + 1))"; fi
}

deploy() {
  local emergency="$1" notes="$2" version branch ws_url
  version="$(next_version)"
  branch="${DEPLOY_BRANCH:-$(git rev-parse --abbrev-ref HEAD)}"
  start="$(git rev-parse HEAD)"
  ws_url="wss://${DEPLOY_SITE_URL#https://}/ws"

  say "[1/5] Checks"
  [ "$branch" != HEAD ] || die "no branch is checked out: name it in DEPLOY_BRANCH"
  [ -z "$(git status --porcelain)" ] || die "there are uncommitted changes; what is deployed must be what is committed (git status)"
  check_pushable "$branch"
  on_server "bash -s -- check $version" <"$release_dir/build-release.sh"
  release_notes "$notes" check

  say "[2/5] Version $version (local files only)"
  trap restore EXIT
  printf '%s\n' "$version" >VERSION
  # The service worker's cache name: a new one makes every browser fetch the new files.
  sed -i -E "s/domino-poker-v[0-9.]+/domino-poker-v$version/" apps/web/public/sw.js
  grep -q "domino-poker-v$version\"" apps/web/public/sw.js || die "the cache name in apps/web/public/sw.js did not change"
  release_notes "$notes" fold "$version"
  # Everything was committed before, so what is new now is this script's own work. From here
  # the index holds the release: it is what goes to the server and what is committed.
  git add --all
  staged=1

  say "[3/5] Build on the server (the site keeps running)"
  on_server "bash -s -- prepare $version" <"$release_dir/build-release.sh"
  packed "$(git write-tree)" -- . "${left_out[@]}" | on_server "tar xzf - --no-same-owner -C /opt/domino-poker/releases/$version.tmp"
  on_server "bash -s -- build $version $ws_url" <"$release_dir/build-release.sh"

  say "[4/5] Commit and push to $branch"
  [ "$(git rev-parse HEAD)" = "$start" ] || die "HEAD moved during the build"
  git commit --quiet --message "chore: release $version"
  trap - EXIT
  git push --quiet origin "HEAD:refs/heads/$branch" || die "$version is built and committed, but the push failed.
Push it by hand, then run on the server: $updater enqueue $version $emergency"

  say "[5/5] Queue"
  on_server "$updater enqueue $version $emergency"
  watch
}

# A push that fails after a build of several minutes would be a pity.
check_pushable() {
  git fetch --quiet origin "$1" || die "origin has no branch '$1', or it cannot be reached"
  git merge-base --is-ancestor FETCH_HEAD HEAD || die "origin/$1 has commits that are not here: pull first"
}

release_notes() {
  local wanted="$1"
  shift
  if [ "$wanted" -eq 0 ]; then
    say "  release notes: skipped (--no-notes)"
  elif [ ! -f "$notes_script" ]; then
    say "  release notes: skipped, $notes_script does not exist yet"
  else
    node "$notes_script" "$@" || die "release notes: '$notes_script $*' failed"
  fi
}

# Until the commit, a failure leaves the repository as it was: no version is used up.
restore() {
  local code=$?
  trap - EXIT
  # Not after the index was filled: others may have put new files here during the build.
  if [ "$staged" -eq 0 ]; then git add --all; fi
  git diff --cached --name-only --no-renames -z "$start" |
    git restore --source="$start" --staged --worktree --pathspec-from-file=- --pathspec-file-nul
  printf 'The local files are as before; the version was not used up.\n' >&2
  exit "$code"
}

# With nobody playing the switch takes seconds; otherwise it is left to the server.
watch() {
  on_server "bash -s" <<'WATCH'
for _ in $(seq 1 30); do
  if [ ! -e /opt/domino-poker/update/pending.json ] && [ ! -e /opt/domino-poker/update/switching.json ]; then break; fi
  sleep 2
done
status="$(/opt/domino-poker/updater/updater status)"
printf '%s\n' "$status"
if [ -e /opt/domino-poker/update/pending.json ]; then
  echo "It waits until nobody plays (or 04:00). Look again: /opt/domino-poker/updater/updater status"
elif grep -q '^last work: .* failed ' <<<"$status"; then
  exit 1
fi
WATCH
}

main "$@"
