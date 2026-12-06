#!/usr/bin/env bash
set -euo pipefail

revision=${1:-}
if [[ ! "$revision" =~ ^[a-f0-9]{40}$ ]]; then
  echo "Provide a full Git commit SHA." >&2
  exit 1
fi

root=/opt/urbanflow
remote=https://github.com/teodorabaluta/urban-digital-twin.git
env_file="$root/shared/.env"
test -s "$env_file"
mkdir -p "$root/releases"
exec 9>"$root/deploy.lock"
flock -w 60 9

release="$root/releases/$revision"
if [[ ! -d "$release" ]]; then
  if [[ ! -d "$root/source/.git" ]]; then
    git clone --no-checkout "$remote" "$root/source"
  fi
  git -C "$root/source" fetch --no-tags origin "$revision"
  staging=$(mktemp -d "$root/releases/.staging.XXXXXXXX")
  git -C "$root/source" archive "$revision" | tar -xf - -C "$staging"
  test -f "$staging/compose.azure.yml"
  mv -T "$staging" "$release"
fi

compose() {
  local directory=$1
  shift
  docker compose --parallel 1 --project-name urbanflow --env-file "$env_file" \
    -f "$directory/docker-compose.yml" -f "$directory/compose.azure.yml" "$@"
}

previous=$(readlink -f "$root/current" || true)
compose "$release" config --quiet
compose "$release" build
compose "$release" up -d --wait --wait-timeout 180 db
compose "$release" exec -T db sh -c \
  'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$release/db/init.sql"

if ! compose "$release" up -d --no-build --wait --wait-timeout 180 ||
   ! compose "$release" exec -T backend wget -qO- http://localhost:5000/health; then
  if [[ -d "$previous" && "$previous" != "$release" && -f "$previous/compose.azure.yml" ]]; then
    compose "$previous" up -d --build --wait --wait-timeout 180
  fi
  exit 1
fi

ln -sfn "$release" "$root/current"
printf '\nURBANFLOW_DEPLOYED %s\n' "$revision"
