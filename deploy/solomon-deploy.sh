#!/bin/bash
# Install as /usr/local/sbin/solomon-deploy. Only the no-argument entry point is allowed by sudo.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C GIT_TERMINAL_PROMPT=0

if (( $# == 0 )); then
  IFS= read -rt 10 -n 120 request
  [[ $request =~ ^([0-9a-f]{40})\ (sha256:[0-9a-f]{64})$ ]] || exit 64
  # A disconnected runner must not interrupt a migration or rollback.
  exec systemd-run --quiet --collect --wait --unit=solomon-deploy --property=UMask=0077 \
    --setenv=HOME=/root /usr/local/sbin/solomon-deploy "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
fi

[[ $# == 2 && $1 =~ ^[0-9a-f]{40}$ && $2 =~ ^sha256:[0-9a-f]{64}$ ]] || exit 64
revision=$1
trap 'echo "Deployment failed at line $LINENO for $revision" >&2' ERR
source=https://github.com/bifenbecker/solomon
image=ghcr.io/bifenbecker/solomon@$2
base=/opt/solomon
config=/etc/solomon/production.env
manifest=/etc/solomon/release.txt
gate=/var/lib/solomon/maintenance
exec 9>/run/lock/solomon-release.lock
flock -n 9

previous=$(readlink -e "$base/current")
old=$(git -C "$previous" rev-parse HEAD)
next=$base/releases/$revision
release=$previous
dc() { docker compose -p solomon --env-file "$config" -f "$release/compose.yaml" "$@"; }
db() { dc exec -T postgres psql -XqAt -v ON_ERROR_STOP=1 -U solomon -d solomon -c "$1"; }
schema() {
  db "SELECT digest || '  db/' || name FROM solomon_migrations ORDER BY name COLLATE \"C\""
}
registry_idle() {
  [[ $(db "SELECT phase IN ('idle','failed') AND requested_at IS NULL FROM registry_job") == t ]]
}
point() {
  ln -sfnT "$1" "$work/current"
  mv -Tf "$work/current" "$base/current"
}
expect_status() {
  local attempt code
  for attempt in {1..8}; do
    if code=$(curl -sS --max-time 5 --resolve "${origin#https://}:443:127.0.0.1" \
      -o /dev/null -w '%{http_code}' "$origin/api/health") && [[ $code == "$1" ]]; then
      return 0
    fi
    sleep 1
  done
  echo "Expected HTTP $1 from /api/health, received $code" >&2
  return 1
}

check_bucket() {
  dc exec -T app node --input-type=module <<'JS'
import { S3Client, HeadBucketCommand } from "@aws-sdk/client-s3"
const e = process.env
const s3 = new S3Client({
  endpoint: e.S3_ENDPOINT, region: e.S3_REGION, forcePathStyle: true,
  credentials: { accessKeyId: e.S3_ACCESS_KEY_ID, secretAccessKey: e.S3_SECRET_ACCESS_KEY },
})
try {
  await s3.send(new HeadBucketCommand({ Bucket: e.S3_BUCKET }), { abortSignal: AbortSignal.timeout(6000) })
} catch {
  process.exitCode = 1
} finally {
  s3.destroy()
}
JS
}

start_runtime() {
  local worker attempt
  dc up -d --no-deps --force-recreate --no-build --pull never --wait --wait-timeout 120 app
  [[ $(docker inspect -f '{{.Image}}' "$(dc ps -q app)") == "$1" ]]
  for attempt in {1..10}; do
    if check_bucket; then break; fi
    (( attempt < 10 )) || return 1
    sleep 2
  done
  dc up -d --no-deps --force-recreate --no-build --pull never worker
  worker=$(dc ps -q worker)
  for attempt in {1..30}; do
    [[ $(docker inspect -f '{{.Image}} {{.State.Running}} {{.RestartCount}}' "$worker") == "$1 true 0" ]]
    if docker logs "$worker" 2>&1 | grep -Fx 'Solomon worker ready' >/dev/null; then return 0; fi
    sleep 1
  done
  return 1
}

snapshot() {
  dc exec -T postgres pg_dump -U solomon -Fc -Z1 --no-owner --no-acl \
    --exclude-schema=pgboss solomon > "$backup/database.dump"
  dc exec -T postgres pg_restore --exit-on-error --file=/dev/null < "$backup/database.dump"
  dc stop -t 30 storage
  tar --sparse --numeric-owner --xattrs -cpf "$backup/objects.tar" -C "$objects" .
  tar --compare -f "$backup/objects.tar" -C "$objects"
  dc start storage
  (cd "$backup" && sha256sum database.dump objects.tar > SHA256SUMS && sha256sum -c SHA256SUMS)
}

rollback() {
  echo "Restoring runtime $old" >&2
  touch "$gate"
  dc stop -t 30 worker app migrate
  release=$previous
  docker tag "$running" solomon:local
  docker tag "$running" "solomon:$old"
  dc start storage
  start_runtime "$running"
  point "$previous"
  install -m 600 "$backup/previous-release.txt" "$manifest"
  rm -f "$gate"
  expect_status 200
}

finish() {
  local result=$? rollback_result
  trap - EXIT
  set +e
  if (( migration_started )); then
    # migrate.mjs commits one file at a time; the previous code may be incompatible.
    touch "$gate"
    dc stop -t 30 worker app migrate
    echo "Migration or startup failed. Maintenance enabled. Inspect $backup before recovery." >&2
  elif (( changing )); then
    # Keep errexit inside rollback: putting the subshell in an if condition disables it.
    (set -e; rollback)
    rollback_result=$?
    if (( rollback_result )); then
      touch "$gate"
      echo "Rollback failed. Maintenance enabled. Check $backup and the service journal." >&2
    fi
  elif (( gated )); then
    rm -f "$gate"
  fi
  rm -rf "$work"
  exit "$result"
}

[[ -L $base/current && $previous == "$base/releases/$old" && $(readlink -e "$previous/.env") == "$config" ]]
[[ $(stat -c '%u:%a' "$config") == 0:600 && ! -e $gate ]]
work=$(mktemp -d "$base/releases/.incoming.XXXXXXXX")
migration_started=0
changing=0
gated=0
trap finish EXIT

# Fetch public sources independently. Compose changes require a separate administrator review.
git clone -q --no-checkout --no-tags --single-branch -b main "$source.git" "$work/repo"
git -C "$work/repo" merge-base --is-ancestor "$revision" refs/remotes/origin/main
git -C "$work/repo" merge-base --is-ancestor "$old" "$revision"
if [[ ! -e $next ]]; then
  git -C "$work/repo" -c core.autocrlf=false checkout -q --detach "$revision"
  ln -sT "$config" "$work/repo/.env"
  mv -T "$work/repo" "$next"
fi
[[ ! -L $next && ! -L $next/compose.yaml && $(readlink -e "$next/.env") == "$config" ]]
[[ $(git -C "$next" rev-parse HEAD) == "$revision" && -z $(git -C "$next" status --porcelain) ]]
cmp "$previous/compose.yaml" "$next/compose.yaml"
[[ $(stat -c '%u:%a' /etc/solomon/attestations.token) == 0:600 ]]
GH_TOKEN="$(< /etc/solomon/attestations.token)" gh attestation verify "oci://$image" --repo bifenbecker/solomon \
  --cert-identity-regex '^https://github\.com/bifenbecker/solomon/\.github/workflows/deploy\.yml@refs/tags/.+$' \
  --source-digest "$revision" --deny-self-hosted-runners
docker pull --platform linux/amd64 "$image"
labels='{{.Os}}/{{.Architecture}} {{index .Config.Labels "org.opencontainers.image.source"}} {{index .Config.Labels "org.opencontainers.image.revision"}}'
[[ $(docker image inspect -f "$labels" "$image") == "linux/amd64 $source $revision" ]]
target=$(docker image inspect -f '{{.Id}}' "$image")
running=$(docker inspect -f '{{.Image}}' "$(dc ps -q app)")
[[ $(docker inspect -f '{{.Image}}' "$(dc ps -q worker)") == "$running" ]]
[[ $(docker image inspect -f '{{.Id}}' solomon:local) == "$running" ]]
[[ $(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$running") == "$old" ]]
[[ $(dc exec -T app node -p 'process.env.S3_ENDPOINT') == http://storage:8333 ]]
mount='{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}'
[[ $(docker inspect -f "$mount" "$(dc ps -q storage)") == solomon_objects ]]
objects=$(docker volume inspect -f '{{.Mountpoint}}' solomon_objects)
[[ -d $objects ]]
origin=$(dc exec -T app node -p 'process.env.APP_ORIGIN')
[[ $origin =~ ^https://[a-zA-Z0-9.-]+$ ]]
expect_status 200
check_bucket
schema > "$work/applied"
(cd "$next" && sha256sum --quiet -c "$work/applied" && sha256sum db/*.sql > "$work/expected")
database_bytes=$(db 'SELECT pg_database_size(current_database())')
object_bytes=$(du -sB1 "$objects" | cut -f1)
available=$(df -B1 --output=avail /var/backups/solomon | tail -1)
(( available > database_bytes + object_bytes + 1073741824 ))
registry_idle

backup=$(mktemp -d "/var/backups/solomon/$(date -u +%Y%m%dT%H%M%SZ)-${revision:0:12}.XXXXXX")
echo "Deploying $revision; backup: $backup"
cp "$manifest" "$backup/previous-release.txt"
printf '%s\n' "$old" "$running" > "$backup/previous-image.txt"
docker tag "$running" solomon:rollback
gated=1
printf '%s\n' "$backup" > "$gate"
expect_status 503
changing=1
dc stop -t 30 worker app
registry_idle
snapshot

# All three runtime services share the local alias in the reviewed Compose file.
release=$next
docker tag "$target" solomon:local
if ! cmp -s "$work/applied" "$work/expected" || ! cmp -s "$previous/scripts/migrate.mjs" "$next/scripts/migrate.mjs"; then
  migration_started=1
fi
dc up --no-deps --force-recreate --no-build --pull never --exit-code-from migrate migrate
schema | cmp - "$work/expected"
start_runtime "$target"
docker tag "$target" "solomon:$revision"
point "$next"
{
  date -u +%FT%TZ
  printf '%s\n' "$origin" "$source/commit/$revision" "$revision" "$image" "$target" "$backup"
  (cd "$next" && sha256sum public/sw.js compose.yaml Dockerfile db/*.sql)
} > "$manifest.next"
mv -Tf "$manifest.next" "$manifest"
rm -f "$gate"
expect_status 200
migration_started=0
changing=0
gated=0
echo "Live: $revision ($image)"
