#!/bin/bash
# The anon and service-role keys of the self-hosted sign-in (#427, #432) under CME's rules for vm1: the CLICS
# operator has no `docker run`, so auth-role-keys.cjs runs through this entry on the operator's sudo list,
# installed by CME from the reviewed main, root-owned, with auth-role-keys.cjs and mint-role-keys.conf beside it:
#
#   sudo /usr/local/lib/clics-auth/mint-role-keys.sh             # the env files hold no key yet
#   sudo /usr/local/lib/clics-auth/mint-role-keys.sh --replace   # they hold the hosted project's (the move)
#
# It hands GOTRUE_JWT_SECRET's line of gotrue.env (that line only) to auth-role-keys.cjs in a throwaway
# container with no network and no log, and writes the two keys it mints into the env files in place:
# SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY in backend.env, SUPABASE_SERVICE_ROLE_KEY in rimpl.env. Each
# file keeps its mode and every other line. It prints the anon key, a public value (the Portal's
# CLICS_SUPABASE_ANON_KEY and the dashboard's build take it), and of the service-role key only the first 12
# hex digits of its sha256: the key itself is never on a screen, in an argv, an environment variable or a log,
# nor in any file but the two env files. The services read the new keys when a deploy next recreates them.
#
# mint-role-keys.conf: NAME=value lines, only these names, none a secret:
#   CLICS_NODE_IMAGE   the image the tool runs in: the backend's base, node:22-slim, pinned by digest
#   CLICS_ENV_DIR      the env files' directory (/opt/clics/env when unset)
#
# sudo runs this as root, so whoever can change a file it reads or runs is root too. It refuses to start
# unless this script, auth-role-keys.cjs, mint-role-keys.conf, the docker and setpriv binaries, and every
# directory above each of them and above the env directory, are owned by root (or, in the hermetic test, by
# the user running it) and writable by no group and no other user (a root-owned sticky directory such as /tmp
# aside). The env directory itself is the clics user's, so root does nothing in it: every step on the env
# files runs as that directory's owner (env_files below).
set -euo pipefail
CALLER_PATH=$PATH
export PATH=/usr/sbin:/usr/bin:/sbin:/bin HOME=/root LC_ALL=C LANG=C
unset DOCKER_HOST DOCKER_CONTEXT DOCKER_CONFIG DOCKER_TLS_VERIFY DOCKER_CERT_PATH BASH_ENV ENV CDPATH TMPDIR
umask 077
log() { echo "[mint-role-keys] $*" >&2; }
die() { echo "[mint-role-keys] ERROR: $*" >&2; exit 1; }
usage() { sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 64; }

replace=0
case "$#:${1:-}" in
  0:) ;;
  1:--replace) replace=1 ;;
  *) usage ;;
esac

# The same checks as db-move/run-move.sh.
own_mode() { stat -c '%u %a' "$1" 2>/dev/null || stat -f '%u %p' "$1" 2>/dev/null; }
trusted() { # trusted <absolute path, no symlink in it>: the path and every directory above it
  local p=$1 u m
  while :; do
    # Never a here-string for what trust rests on: bash before 5.1 passes one through a temporary file.
    read -r u m < <(own_mode "$p") || true
    [ -n "${m:-}" ] || die "cannot read the owner of $p"
    [ "$u" = 0 ] || [ "$u" = "$EUID" ] || die "$p is owned by uid $u: everything this script trusts must be root's"
    if (( 8#$m & 8#022 )) && ! { [ -d "$p" ] && [ "$u" = 0 ] && (( 8#$m & 8#1000 )); }; then
      die "$p can be changed by its group or by other users"
    fi
    [ "$p" != / ] || return 0
    p=$(dirname "$p")
  done
}
real_file() { # real_file <path> -> the absolute path, with every directory resolved; a symlinked file is refused
  [ -f "$1" ] || die "$1 is not a file"
  [ ! -L "$1" ] || die "$1 is a symlink"
  echo "$(cd -P "$(dirname "$1")" && pwd)/$(basename "$1")"
}

SELF=$(real_file "$0")
HERE=$(dirname "$SELF")
TOOL=$(real_file "$HERE/auth-role-keys.cjs")
[ -f "$HERE/mint-role-keys.conf" ] || die "no $HERE/mint-role-keys.conf (CME writes it: ../README.md, Self-hosted sign-in)"
CONF=$(real_file "$HERE/mint-role-keys.conf")
DOCKER=$(PATH=$CALLER_PATH command -v docker) || die "docker is not installed"
case "$DOCKER" in /*) ;; *) die "docker was found at $DOCKER, not an absolute path" ;; esac
trusted "$(cd -P "$(dirname "$DOCKER")" && pwd)"
DOCKER=$(real_file "$(readlink -f "$DOCKER" 2>/dev/null || echo "$DOCKER")")
for f in "$SELF" "$TOOL" "$CONF" "$DOCKER"; do trusted "$f"; done

image='' env_dir=/opt/clics/env n=0 line=''
while IFS= read -r line || [ -n "$line" ]; do
  n=$((n + 1))
  case "$line" in
    ''|'#'*) continue ;;
    CLICS_NODE_IMAGE=?*) image=${line#*=} ;;
    CLICS_ENV_DIR=/?*) env_dir=${line#*=} ;;
    # The line is not printed: it might be a secret written where it does not belong.
    *) die "mint-role-keys.conf line $n: not one of the names it may set" ;;
  esac
done < "$CONF"
[ -n "$image" ] || die "mint-role-keys.conf has no CLICS_NODE_IMAGE"
# By digest only: a tag is whatever the registry serves under it today.
[[ "$image" =~ ^[a-z0-9][A-Za-z0-9._/:-]*@sha256:[0-9a-f]{64}$ ]] || die "CLICS_NODE_IMAGE must be an image pinned by digest (name@sha256:...)"
[[ "$env_dir" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "CLICS_ENV_DIR must be an absolute path"

# The env directory belongs to clics, who can swap any file in it for a symlink at any moment, to any file
# on the host. So root opens, writes, chmods and renames nothing in it. Root checks only that the directory
# itself stays put (every directory above it is root's) and that its owner alone can change it; env_files
# then runs as that owner, through setpriv, and whatever a link there points at, that user could reach
# already.
[ -d "$env_dir" ] && [ ! -L "$env_dir" ] || die "$env_dir is not a directory"
env_dir="$(cd -P "$(dirname "$env_dir")" && pwd)/$(basename "$env_dir")"
trusted "$(dirname "$env_dir")"
read -r OWNER_UID OWNER_GID dir_mode < <(stat -c '%u %g %a' "$env_dir" 2>/dev/null || stat -f '%u %g %Lp' "$env_dir")
if (( 8#$dir_mode & 8#022 )); then die "$env_dir can be changed by its group or by other users"; fi
AS_OWNER=()
if [ "$OWNER_UID" != "$EUID" ]; then
  [ "$EUID" = 0 ] || die "$env_dir belongs to uid $OWNER_UID: run this through sudo"
  SETPRIV=$(command -v setpriv) || die "setpriv is not installed (util-linux)"
  SETPRIV=$(real_file "$(readlink -f "$SETPRIV")")
  SETSID=$(command -v setsid) || die "setsid is not installed (util-linux)"
  SETSID=$(real_file "$(readlink -f "$SETSID")")
  trusted "$SETPRIV"
  trusted "$SETSID"
  # setsid: no controlling terminal either (owner_run, below).
  AS_OWNER=("$SETPRIV" --reuid="$OWNER_UID" --regid="$OWNER_GID" --clear-groups --no-new-privs -- "$SETSID" -w)
fi

env_files() { # env_files check|secret|write REPLACE ENV_DIR; write takes the anon and the service key on stdin
  set -euo pipefail
  umask 077
  local mode=$1 replace=$2 dir=$3 f anon service
  fail() { echo "[mint-role-keys] ERROR: $*" >&2; exit 1; }
  for f in "$dir/gotrue.env" "$dir/backend.env" "$dir/rimpl.env"; do
    [ ! -L "$f" ] || fail "$(basename "$f") is a symlink"
    [ -f "$f" ] || fail "$(basename "$f") is not a file"
    [ -O "$f" ] || fail "$(basename "$f") is not owned by its directory's owner"
  done
  # What the files hold now. No line is printed: each may carry a secret.
  [ "$(grep -c '^GOTRUE_JWT_SECRET=' "$dir/gotrue.env" || true)" = 1 ] ||
    fail "gotrue.env must hold exactly one GOTRUE_JWT_SECRET= line"
  held() { # held FILE NAME: at most one NAME= line, and without --replace no value in it
    local n
    n=$(grep -c "^$2=" "$1") || [ "$n" = 0 ] || fail "cannot read $(basename "$1")"
    [ "$n" -le 1 ] || fail "$(basename "$1") has $n $2= lines: leave one, then run this again"
    [ "$replace" = 1 ] || [ "$(grep -c "^$2=." "$1" || true)" = 0 ] ||
      fail "$(basename "$1") already holds $2 (the hosted project's, before the move): run with --replace to write the new one"
  }
  held "$dir/backend.env" SUPABASE_ANON_KEY
  held "$dir/backend.env" SUPABASE_SERVICE_ROLE_KEY
  held "$dir/rimpl.env" SUPABASE_SERVICE_ROLE_KEY
  case "$mode" in
    check) ;;
    secret) grep '^GOTRUE_JWT_SECRET=' "$dir/gotrue.env" ;;
    write)
      if ! IFS= read -r anon || ! IFS= read -r service; then fail "no keys on stdin"; fi
      rewrite() { # rewrite FILE WITH_ANON(0|1): FILE with the new keys, on stdout
        local line seen_a=0 seen_s=0
        while IFS= read -r line || [ -n "$line" ]; do
          case "$line" in
            SUPABASE_SERVICE_ROLE_KEY=*) printf 'SUPABASE_SERVICE_ROLE_KEY=%s\n' "$service"; seen_s=1 ;;
            SUPABASE_ANON_KEY=*)
              if [ "$2" = 1 ]; then printf 'SUPABASE_ANON_KEY=%s\n' "$anon"; seen_a=1; else printf '%s\n' "$line"; fi ;;
            *) printf '%s\n' "$line" ;;
          esac
        done < "$1"
        [ "$seen_s" = 1 ] || printf 'SUPABASE_SERVICE_ROLE_KEY=%s\n' "$service"
        [ "$2" = 0 ] || [ "$seen_a" = 1 ] || printf 'SUPABASE_ANON_KEY=%s\n' "$anon"
      }
      perm() { stat -c '%a' "$1" 2>/dev/null || stat -f '%Lp' "$1"; }
      # Each file is written beside itself and renamed over the old one: a reader sees the old file or the
      # new, never half of one. Both are written before either is renamed; the trap removes a half-written
      # one, which holds the key.
      new_b='' new_r=''
      trap 'rm -f -- ${new_b:+"$new_b"} ${new_r:+"$new_r"}' EXIT
      new_b=$(mktemp "$dir/.mint-role-keys.XXXXXX")
      new_r=$(mktemp "$dir/.mint-role-keys.XXXXXX")
      rewrite "$dir/backend.env" 1 > "$new_b"
      rewrite "$dir/rimpl.env" 0 > "$new_r"
      chmod "$(perm "$dir/backend.env")" "$new_b"
      chmod "$(perm "$dir/rimpl.env")" "$new_r"
      mv -f -- "$new_b" "$dir/backend.env"; new_b=''
      mv -f -- "$new_r" "$dir/rimpl.env"; new_r=''
      ;;
    *) fail "env_files: no mode $mode" ;;
  esac
}
# env_files in a bash of its own, as the env directory's owner, inheriting nothing but PATH and the locale;
# from /, a directory every user can enter (the caller's may be closed to that owner).
#
# It never holds the operator's terminal: each call below gives it pipes or /dev/null for stdin, stdout and
# stderr, and setsid takes its controlling terminal. Once it runs as the owner, the owner can trace it, and
# a terminal in hand would let a process running as clics ask the operator for a password, or type into
# the operator's shell. What it prints comes back to root as text and is shown as printable ASCII only.
cd /
ENV_FILES="$(declare -f env_files); env_files \"\$@\""
owner_run() { ${AS_OWNER[@]+"${AS_OWNER[@]}"} env -i PATH="$PATH" LC_ALL=C LANG=C bash -c "$ENV_FILES" mint-role-keys "$@"; }
said() { printf '%s\n' "$1" | tr -cd '\n -~' >&2; }

if ! said_it=$(owner_run check "$replace" "$env_dir" 2>&1 < /dev/null > /dev/null); then said "$said_it"; exit 1; fi

sum12() { { sha256sum "$1" 2>/dev/null || shasum -a 256 "$1"; } | cut -c1-12; }
log "kit: mint-role-keys.sh $(sum12 "$SELF"), auth-role-keys.cjs $(sum12 "$TOOL"); image $image; env $env_dir (uid $OWNER_UID)"

# The secret's line goes down a pipe into the container: never an argv. The container keeps no log, so what
# the tool prints (both keys) is only in this variable. It runs as a uid of its own (CONTAINER_UID), not
# nobody's: a host process running as the same uid could read its memory, which holds the secret.
CONTAINER_UID=48432
secret=$(owner_run secret "$replace" "$env_dir" 2> /dev/null < /dev/null) || die "cannot read gotrue.env's GOTRUE_JWT_SECRET line"
out=$(printf '%s\n' "$secret" |
  "$DOCKER" run --rm -i --log-driver none --network none --read-only --cap-drop ALL \
    --security-opt no-new-privileges --pids-limit 64 --user "$CONTAINER_UID:$CONTAINER_UID" \
    -v "$TOOL:/tool/auth-role-keys.cjs:ro" "$image" node /tool/auth-role-keys.cjs) || die "auth-role-keys.cjs failed"
unset secret

anon='' service='' jwt='^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'
# Read through a pipe, not a here-string: bash before 5.1 writes a here-string to a temporary file.
while IFS= read -r line; do
  case "$line" in
    SUPABASE_ANON_KEY=*) anon=${line#*=} ;;
    SUPABASE_SERVICE_ROLE_KEY=*) service=${line#*=} ;;
    *) die "auth-role-keys.cjs printed a line it should not" ;;
  esac
done < <(printf '%s\n' "$out")
unset out
[[ "$anon" =~ $jwt && "$service" =~ $jwt ]] || die "auth-role-keys.cjs did not print two keys"
role_of() { # role_of JWT -> the role claim (the payload is no secret; the signature is)
  local p=${1#*.}
  p=${p%%.*}
  p=$(printf '%s' "$p" | tr '_-' '/+')
  while [ $(( ${#p} % 4 )) != 0 ]; do p="$p="; done
  printf '%s' "$p" | base64 -d 2>/dev/null | sed -n 's/.*"role":"\([a-z_]*\)".*/\1/p'
}
if [ "$(role_of "$anon")" != anon ] || [ "$(role_of "$service")" != service_role ]; then
  die "the minted keys do not carry the anon and service_role roles"
fi

if ! said_it=$(printf '%s\n%s\n' "$anon" "$service" | owner_run write "$replace" "$env_dir" 2>&1 > /dev/null); then
  said "$said_it"; die "the env files were not written"
fi

fp=$(printf '%s' "$service" | { sha256sum 2>/dev/null || shasum -a 256; } | cut -c1-12)
unset service
log "backend.env: SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY written; rimpl.env: SUPABASE_SERVICE_ROLE_KEY written (modes kept)"
log "service-role key: not shown; sha256 begins $fp"
log "anon key (public: the Portal's CLICS_SUPABASE_ANON_KEY, the dashboard's NEXT_PUBLIC_SUPABASE_ANON_KEY):"
printf '%s\n' "$anon"
log "the services read the keys when a deploy next recreates them"
