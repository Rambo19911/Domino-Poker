#!/usr/bin/env bash
# Brings a stock of puzzles to the server, once the release that knows them runs there.
#
#   bash deploy/release/import-puzzles.sh <file>.stock.jsonl
#
# The file is made here, by scripts/puzzles.mjs and then apps/server/src/puzzles/arrangePuzzles.ts, and never gets into git:
# the repository is public, and the answers are in it. It can be brought again: what the server has already stays as it is.
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[ $# -eq 1 ] || die "usage: import-puzzles.sh <file>.stock.jsonl"
file="$1"
[ -s "$file" ] || die "there is no file '$file', or it is empty"
load_target

# Queued is not running: the release waits until nobody plays, and until it has started once the tables are not there.
version="$(tr -d '[:space:]' <"$repo_dir/VERSION")"
status="$(on_server "/opt/domino-poker/updater/updater status" </dev/null)"
grep -qxF "running: $version" <<<"$status" || die "$version does not run on the server yet. It says:
$status"
if grep -q '^switching: ' <<<"$status"; then die "the server is being switched just now. Try again in a minute."; fi

# Only root and the game's own user can read it there, and it is deleted however this ends.
on_server "$(
  cat <<'IMPORT'
set -euo pipefail
folder="$(mktemp -d)"
trap 'rm -rf "$folder"' EXIT
trap 'exit 1' HUP INT TERM
cat >"$folder/puzzles"
chown -R domino:domino "$folder"
cd /opt/domino-poker/current
runuser -u domino -- /usr/bin/env node apps/server/dist/puzzles/importPuzzles.js "$folder/puzzles" </dev/null
IMPORT
)" <"$file"
