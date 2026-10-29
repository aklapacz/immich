#!/bin/sh
set -eu
APP_DIR=/volume2/docker/immich
PACKAGE_DIR="$APP_DIR/work/library-access-v3.3.5-stacks"
IMAGE=immich-local/immich-server:v3.3.5-library-access.3
[ "$(id -u)" = 0 ] || { echo 'Bitte als root in der administrativen NAS-Sitzung starten.' >&2; exit 1; }
cd "$APP_DIR"
grep -qx 'IMMICH_VERSION=v3.3.5' .env || { echo 'Dieses Paket benoetigt Immich v3.3.5.' >&2; exit 1; }
CURRENT_IMAGE=$(docker inspect immich_server --format '{{.Config.Image}}')
case "$CURRENT_IMAGE" in
  ghcr.io/immich-app/immich-server:v3.3.5|immich-local/immich-server:v3.3.5-library-filter.[1-5]|immich-local/immich-server:v3.3.5-library-access.[1-2]|"$IMAGE") ;;
  *) echo "Unerwartetes Server-Image: $CURRENT_IMAGE" >&2; exit 1 ;;
esac
cd "$PACKAGE_DIR"
sha256sum -c image.sha256
docker load -i immich-library-access-v3.3.5.tar
docker image inspect "$IMAGE" >/dev/null
cd "$APP_DIR"
BACKUP_DIR="$PACKAGE_DIR/install-backup-$(date +%Y%m%d-%H%M%S)"
mkdir "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
cp -p docker-compose.yml .env "$BACKUP_DIR/"
printf '%s\n' "$CURRENT_IMAGE" > "$BACKUP_DIR/previous-image.txt"
echo 'Datenbanksicherung vor der Zugriffsverwaltung wird erstellt ...'
if ! docker exec immich_postgres sh -c 'exec pg_dump -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-immich}" --format=custom' > "$BACKUP_DIR/database.dump"; then
  echo 'Datenbanksicherung fehlgeschlagen. Installation abgebrochen.' >&2; exit 1
fi
chmod 600 "$BACKUP_DIR/database.dump"
test -s "$BACKUP_DIR/database.dump"
docker exec -i immich_postgres pg_restore --list < "$BACKUP_DIR/database.dump" > "$BACKUP_DIR/database.contents"
sed -e "s|^\([[:space:]]*image: \)ghcr.io/immich-app/immich-server:.*$|\1$IMAGE|" \
    -e "s|^\([[:space:]]*image: \)immich-local/immich-server:v3.3.5-library-.*$|\1$IMAGE|" \
    docker-compose.yml > "$BACKUP_DIR/compose.new"
grep -q "image: $IMAGE" "$BACKUP_DIR/compose.new"
cp "$BACKUP_DIR/compose.new" docker-compose.yml
if ! docker compose config --quiet; then
  cp -p "$BACKUP_DIR/docker-compose.yml" docker-compose.yml
  exit 1
fi
# Do not automatically revert to a version that does not enforce the new access rules.
docker compose up -d --no-deps immich-server
echo "Zugriffsverwaltung installiert. Sicherung: $BACKUP_DIR"
echo 'Datenbankmigration und Startpruefung abwarten. Danach Browser mit Strg+F5 neu laden.'
echo 'Verwaltung > Externe Bibliotheken > Bibliothek > Benutzerzugriff'
docker compose ps immich-server
