#!/usr/bin/env bash
# Run from the VPS repository root, once per side.
set -euo pipefail

side=${1:?expected frontend or backend}
ref="refs/deployed/$side"
export AI_ENABLED=false ML_SERVICE_URL='' COMPOSE_PROFILES=''
shared=(package.json package-lock.json packages .dockerignore docker-compose.yml deploy/build-dev.sh)
case "$side" in
  frontend) paths=(apps/web deploy/nginx) ;;
  backend) paths=(apps/server infra/postgres) ;;
  *) echo "Unknown deployment target: $side" >&2; exit 2 ;;
esac

if [[ ${2:-auto} == auto ]] && git rev-parse --verify --quiet "$ref" >/dev/null &&
   git diff --quiet "$ref" HEAD -- "${shared[@]}" "${paths[@]}"; then
  echo "Skipping unchanged $side"
  exit 0
fi

echo "Building $side"
if [[ $side == frontend ]]; then
  docker compose build nginx
  docker compose up -d --wait --no-deps --no-build --force-recreate nginx
else
  docker compose build server
  # Stop any old dev collector without deleting its model volume.
  docker compose --profile ai stop ml-service
  if ! docker compose up -d --wait --no-build server; then
    docker compose ps -a server
    docker compose logs --tail 60 server
    exit 1
  fi
  # Refresh the static upstream address if Docker assigned the API a new IP.
  if [[ -n $(docker compose ps -q nginx) ]]; then
    docker compose exec -T nginx nginx -s reload
  fi
fi

# A failed build or health check must still be retried on the next push.
git update-ref "$ref" HEAD
echo "Deployed $side"
