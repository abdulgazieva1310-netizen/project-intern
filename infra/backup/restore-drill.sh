#!/usr/bin/env bash
# Restore drill and disaster restore (#71): download the newest dump and its
# manifest, restore into a database and check it against the manifest. The
# manifest was written in the same snapshot as the dump, so this works when the
# original database is gone.
#
#   BACKUP_S3_ENDPOINT=... BACKUP_S3_BUCKET=... BACKUP_S3_ACCESS_KEY_ID=... \
#   BACKUP_S3_SECRET_ACCESS_KEY=... BACKUP_PREFIX=db-backups/prod \
#   PGHOST=... PGPORT=... PGUSER=... PGPASSWORD=... \
#   infra/backup/restore-drill.sh
#
# TARGET_DB (default internradar_restore_drill) is dropped and recreated; for a
# real restore set it to the new database's name and KEEP_SCRATCH=1. DUMP=<name>
# picks a dump instead of the newest. Needs psql, pg_restore (the server's major
# version) and mc. Exits non-zero if any check fails.
set -euo pipefail

TARGET_DB="${TARGET_DB:-internradar_restore_drill}"
MANIFEST_SQL="$(cd "$(dirname "$0")/../helm/internradar/files" && pwd)/manifest.sql"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
export MC_CONFIG_DIR="$WORK/mc"

now() { date +%s.%N; }
took() { printf '%.1f s' "$(echo "$(now) - $1" | bc)"; }

echo "== 1. Download the dump and its manifest"
t=$(now)
mc alias set backup "$BACKUP_S3_ENDPOINT" "$BACKUP_S3_ACCESS_KEY_ID" "$BACKUP_S3_SECRET_ACCESS_KEY" > /dev/null
src="backup/$BACKUP_S3_BUCKET/$BACKUP_PREFIX"
dump="${DUMP:-$(mc ls "$src/" | awk '{print $NF}' | grep '\.dump$' | sort | tail -1)}"
[ -n "$dump" ] || { echo "no dumps under $BACKUP_PREFIX" >&2; exit 1; }
mc cp --quiet "$src/$dump" "$WORK/restore.dump" > /dev/null
mc cp --quiet "$src/${dump%.dump}.manifest" "$WORK/expected.txt" > /dev/null \
  || { echo "no manifest for $dump" >&2; exit 1; }
echo "   $dump, $(du -h "$WORK/restore.dump" | cut -f1), $(took "$t")"

echo "== 2. Restore into $TARGET_DB"
t=$(now)
psql -X -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS \"$TARGET_DB\"" -c "CREATE DATABASE \"$TARGET_DB\""
pg_restore --dbname "$TARGET_DB" --no-owner --no-privileges --jobs 4 --exit-on-error "$WORK/restore.dump"
echo "   restored in $(took "$t")"

echo "== 3. Check against the manifest"
psql -X -d "$TARGET_DB" -v ON_ERROR_STOP=1 -At -f "$MANIFEST_SQL" > "$WORK/restored.txt"
failed=0
while IFS= read -r line; do
  key="${line%%=*}"; want="${line#*=}"
  got="$(grep -F -m1 "$key=" "$WORK/restored.txt" | cut -d= -f2- || true)"
  if [ -z "$got" ]; then
    printf '   MISSING  %-50s expected %s\n' "$key" "$want"; failed=1
  elif [ "$got" != "$want" ]; then
    printf '   DIFFERS  %-50s expected %s, got %s\n' "$key" "$want" "$got"; failed=1
  else
    printf '   ok       %-50s %s\n' "$key" "$got"
  fi
done < "$WORK/expected.txt"

if [ "${KEEP_SCRATCH:-0}" != 1 ]; then
  psql -X -d postgres -qc "DROP DATABASE \"$TARGET_DB\""
fi
if [ "$failed" != 0 ]; then
  echo "== FAILED: the restored database does not match the manifest" >&2
  exit 1
fi
echo "== Done: every table, row count, index count and the migration match"
