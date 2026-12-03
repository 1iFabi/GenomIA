#!/usr/bin/env bash
# Deploys the newest commit on main whose "tests" workflow passed on GitHub. genomia-deploy.timer runs it
# every 5 minutes on each node; /etc/genomia/deploy.env sets ROLE:
#   frontend     host44: builds the frontend from the git clone in /opt/genomia-src and publishes it to nginx
#   api-migrate  host53: builds the API image, migrates the database once, swaps the container
#   api          host41: builds the API image and swaps the container once host53 has migrated
# The API nodes have no git: they download the commit's source as a tarball from GitHub (public repo).
# Installed as a copy (/usr/local/sbin/genomia-deploy), never run from the repo: a checkout would rewrite it
# while bash is still reading it.
set -euo pipefail

REPO=1iFabi/GenomIA
SRC=/opt/genomia-src
WEB=/usr/share/nginx/genomia
UNIT=/etc/containers/systemd/genomia-api.container
IMAGE=localhost/genomia-api
KEEP=3 # API images kept for going back by hand
BUILDER=genomia-build # host44: unprivileged user that fetches and builds; root only publishes
ROLE=${ROLE:?set ROLE in /etc/genomia/deploy.env: frontend, api-migrate or api}

log() { echo "[$ROLE] $*"; }
die() { echo "[$ROLE] ERROR: $*" >&2; exit 1; }
json() { python3 -c "import json, sys; d = json.load(sys.stdin); print($1)"; }

exec 9>/run/genomia-deploy.lock
flock -n 9 || exit 0 # a deploy is still running

# newest main push whose tests passed (public repo: no token; 3 nodes x 12 calls/h stay under GitHub's 60/h)
full=$(curl -fsS "https://api.github.com/repos/$REPO/actions/workflows/tests.yml/runs?branch=main&event=push&status=success&per_page=1" \
  | json 'd["workflow_runs"][0]["head_sha"] if d["workflow_runs"] else ""')
[ -n "$full" ] || { log "no main commit has passed its tests yet"; exit 0; }
sha=${full:0:7}

case $ROLE in
  frontend) current=$(cat "$WEB/version.txt" 2>/dev/null || true) ;;
  api|api-migrate) current=$(sed -n "s|^Image=$IMAGE:||p" "$UNIT") ;;
  *) die "unknown ROLE $ROLE" ;;
esac
STATE=/var/lib/genomia-deploy/checked # newest green commit this node already looked at and had nothing to do
checked=$(cat "$STATE" 2>/dev/null || true)
if [ "$sha" = "$current" ] || [ "$sha" = "$checked" ]; then exit 0; fi

# rebuild only what the new commits touched: frontend/ on host44, backend/sequoh/ on the API nodes
case $ROLE in frontend) mine=frontend/ ;; *) mine=backend/sequoh/ ;; esac
if [ -n "$current" ]; then
  # GitHub lists at most 300 files per comparison: past that, or if it cannot compare, deploy anyway
  changed=$(curl -fsS "https://api.github.com/repos/$REPO/compare/$current...$full" \
    | json '"ALL" if len(d["files"]) >= 300 else "\n".join(f["filename"] for f in d["files"])' 2>/dev/null) || changed=ALL
  if [ "$changed" != ALL ] && ! grep -q "^$mine" <<<"$changed"; then
    log "$sha changes nothing under $mine; $current stays"
    mkdir -p "${STATE%/*}" && echo "$sha" > "$STATE"
    exit 0
  fi
fi
log "deploying $sha (was ${current:-nothing})"

deploy_frontend() {
  umask 002 # /opt/genomia-src is shared by the genomia-deploy group
  as_builder() { runuser -u "$BUILDER" -- "$@"; }
  g() { as_builder git -c safe.directory="$SRC" -C "$SRC" "$@"; }
  command -v npm >/dev/null || die "npm is not installed on this node"
  [ -f "$SRC/frontend/.env.production.local" ] || die "missing $SRC/frontend/.env.production.local (VITE_GOOGLE_CLIENT_ID)"
  g fetch -q origin main
  g merge-base --is-ancestor "$full" origin/main || die "$sha passed its tests but is no longer on main"
  g checkout -qf --detach "$full"
  ( cd "$SRC/frontend" && as_builder npm ci --no-audit --no-fund && as_builder npm run build )
  rm -rf "$WEB.prev" && cp -a "$WEB" "$WEB.prev"
  cp -r "$SRC/frontend/dist/." "$WEB/"
  echo "$sha" > "$WEB/version.txt"
  chown -R root:root "$WEB" && restorecon -R "$WEB"
  if [ "$(curl -fsSk --resolve genomia.uoh.cl:443:127.0.0.1 https://genomia.uoh.cl/version.txt)" != "$sha" ]; then
    rm -rf "$WEB" && cp -a "$WEB.prev" "$WEB" && restorecon -R "$WEB"
    die "nginx did not serve $sha; the previous frontend is back"
  fi
  # every build adds newly hashed bundles: the copy above just touched the live ones, so whatever is older
  # than a week is a bundle no page served in the last week can still ask for
  find "$WEB/assets" -type f -mtime +7 -delete
}

manage() { # a one-off container with the service's secrets, for migrate
  podman run --rm --network host --env-file /etc/genomia/app.env -v /etc/genomia/config:/app/config:ro,z \
    "$IMAGE:$sha" python manage.py "$@"
}

healthy() {
  for _ in $(seq 30); do curl -fsS -o /dev/null http://127.0.0.1:8000/api/status/ && return 0; sleep 2; done
  return 1
}

swap_image() {
  sed -i "s|^Image=.*|Image=$IMAGE:$1|" "$UNIT"
  systemctl daemon-reload
  systemctl restart genomia-api
}

deploy_api() {
  # main must still contain the commit (a rewritten history can leave a passed run on an orphan)
  status=$(curl -fsS "https://api.github.com/repos/$REPO/compare/$full...main" | json 'd["status"]')
  case $status in identical|ahead) ;; *) die "$sha passed its tests but is no longer on main ($status)" ;; esac
  tmp=$(mktemp -d /var/tmp/genomia-deploy.XXXXXX)
  trap 'rm -rf "$tmp"' EXIT
  # shortcut: GitHub only serves the whole repo (~200 MB, mostly frontend media) for the backend's ~2 MB;
  # fine while deploys are a few a day, switch to a backend-only release asset if they get frequent
  curl -fsSL "https://codeload.github.com/$REPO/tar.gz/$full" \
    | tar -xz -C "$tmp" --strip-components=1 --wildcards '*/backend/sequoh/*'
  # docker format: OCI drops the Containerfile HEALTHCHECK
  podman build -q --format docker -t "$IMAGE:$sha" -f "$tmp/backend/sequoh/Containerfile" "$tmp/backend/sequoh" >/dev/null
  if [ "$ROLE" = api-migrate ]; then
    manage migrate --noinput
  elif ! manage migrate --check >/dev/null 2>&1; then
    log "$sha has migrations host53 has not applied yet; trying again next round"
    exit 0
  fi
  swap_image "$sha"
  if ! healthy; then
    [ -n "$current" ] && swap_image "$current"
    die "$sha did not answer /api/status/; back on ${current:-nothing}"
  fi
  # keep the newest $KEEP images (podman lists newest first) and never the one running
  podman images --format '{{.Tag}}' "$IMAGE" | tail -n +$((KEEP + 1)) | grep -vx "$sha" \
    | xargs -r -I{} podman rmi "$IMAGE:{}" >/dev/null || true
  podman image prune -f >/dev/null || true # build layers left without a tagged image
}

case $ROLE in
  frontend) deploy_frontend ;;
  *) deploy_api ;;
esac
log "$sha is live"
