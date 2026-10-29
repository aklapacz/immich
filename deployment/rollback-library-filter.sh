#!/bin/sh
set -eu
cd /volume2/docker/immich
test "$(id -u)" = 0
grep -qx 'IMMICH_VERSION=v3.3.5' .env
grep -q 'image: immich-local/immich-server:v3.3.5-library-filter.5' docker-compose.yml
ROLLBACK_COPY="work/library-filter-v3.3.5/compose.before-rollback-$(date +%Y%m%d-%H%M%S).yml"
cp -p docker-compose.yml "$ROLLBACK_COPY"
sed 's|image: immich-local/immich-server:v3.3.5-library-filter.5|image: ghcr.io/immich-app/immich-server:v3.3.5|' docker-compose.yml > "$ROLLBACK_COPY.new"
cp "$ROLLBACK_COPY.new" docker-compose.yml
docker compose config --quiet
docker compose up -d --no-deps immich-server
