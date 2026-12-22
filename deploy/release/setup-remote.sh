#!/usr/bin/env bash
# Runs setup.sh on the server, with the committed files it installs.
#
#   bash deploy/release/setup-remote.sh [--back | --remove-flat]
set -euo pipefail
# shellcheck source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

case "$*" in
  '' | --back | --remove-flat) ;;
  *) die "unknown option '$*' (known: --back, --remove-flat; one at most)" ;;
esac
load_target
packed HEAD -- deploy tools/updater |
  on_server "set -e; dir=\$(mktemp -d); trap 'rm -rf \"\$dir\"' EXIT; tar xzf - --no-same-owner -C \"\$dir\"; bash \"\$dir/deploy/release/setup.sh\" ${1:-}"
