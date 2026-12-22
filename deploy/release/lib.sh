# shellcheck shell=bash
# Shared by the scripts that run on the development PC: where the server is and how to reach it.

release_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_dir="$(cd "$release_dir/../.." && pwd)"

say() { printf '%s\n' "$*"; }
die() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

# Reads target.env. It holds plain NAME=value lines and is never executed.
load_target() {
  local file="${DEPLOY_TARGET_FILE:-$release_dir/target.env}" name value
  if [ -f "$file" ]; then
    while IFS='=' read -r name value || [ -n "$name" ]; do
      value="${value%$'\r'}"
      case "$name" in
        '' | '#'* | $'\r') ;;
        DEPLOY_HOST | DEPLOY_PORT | DEPLOY_USER | DEPLOY_KEY | DEPLOY_SITE_URL | DEPLOY_BRANCH | DEPLOY_KNOWN_HOSTS)
          [ -n "${!name:-}" ] || printf -v "$name" '%s' "$value"
          ;;
        *) die "$file: unknown setting '$name'" ;;
      esac
    done <"$file"
  fi
  for name in DEPLOY_HOST DEPLOY_KEY DEPLOY_SITE_URL; do
    [ -n "${!name:-}" ] || die "$name is not set (see deploy/release/target.env.example)"
  done
  DEPLOY_KEY="${DEPLOY_KEY/#\~/$HOME}"
  DEPLOY_SITE_URL="${DEPLOY_SITE_URL%/}"
  [ -f "$DEPLOY_KEY" ] || die "the SSH key named by DEPLOY_KEY does not exist"
  [[ "$DEPLOY_SITE_URL" =~ ^https://[A-Za-z0-9.:-]+$ ]] || die "DEPLOY_SITE_URL must look like https://example.com"

  ssh_options=(-i "$DEPLOY_KEY" -p "${DEPLOY_PORT:-22}" -o BatchMode=yes -o ServerAliveInterval=30)
  if [ -n "${DEPLOY_KNOWN_HOSTS:-}" ]; then
    ssh_options+=(-o "UserKnownHostsFile=$DEPLOY_KNOWN_HOSTS")
  fi
}

# on_server COMMAND: runs it there. Standard input goes along.
on_server() {
  ssh "${ssh_options[@]}" "${DEPLOY_USER:-root}@$DEPLOY_HOST" "$1"
}

# packed TREE PATHSPEC...: an archive of what git has, with LF line ends, never of the
# working directory: ignored files (.env, local tools) cannot get in.
packed() {
  git -C "$repo_dir" -c core.autocrlf=false archive --format=tar.gz "$@"
}
