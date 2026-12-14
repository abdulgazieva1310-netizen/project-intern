#!/usr/bin/env bash
# Restore drill (#71): download the newest dump, restore it into a scratch database,
# compare row counts with the source and print how long each step took.
#
#   BACKUP_S3_ENDPOINT=... BACKUP_S3_BUCKET=... BACKUP_S3_ACCESS_KEY_ID=... \
#   BACKUP_S3_SECRET_ACCESS_KEY=... BACKUP_PREFIX=db-backups/prod \
#   PGHOST=... PGPORT=... PGUSER=... PGPASSWORD=... SOURCE_DB=internradar \
#   infra/backup/restore-drill.sh
#
# Needs psql, pg_restore (same major version as the server) and mc. The scratch
# database is dropped at the end unless KEEP_SCRATCH=1.
set -euo pipefail

: "${SOURCE_DB:?name of the live database to compare with}"
SCRATCH_DB="${SCRATCH_DB:-internradar_restore_drill}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
export MC_CONFIG_DIR="$WORK/mc"

now() { date +%s.%N; }
took() { printf '%.1f s' "$(echo "$(now) - $1" | bc)"; }

echo "== 1. Download the newest dump"
t=$(now)
mc alias set backup "$BACKUP_S3_ENDPOINT" "$BACKUP_S3_ACCESS_KEY_ID" "$BACKUP_S3_SECRET_ACCESS_KEY" > /dev/null
latest=$(mc ls "backup/$BACKUP_S3_BUCKET/$BACKUP_PREFIX/" | awk '{print $NF}' | sort | tail -1)
[ -n "$latest" ] || { echo "no dumps under $BACKUP_PREFIX" >&2; exit 1; }
mc cp --quiet "backup/$BACKUP_S3_BUCKET/$BACKUP_PREFIX/$latest" "$WORK/latest.dump" > /dev/null
echo "   $latest, $(du -h "$WORK/latest.dump" | cut -f1), $(took "$t")"

echo "== 2. Restore into $SCRATCH_DB"
t=$(now)
psql -d postgres -qc "DROP DATABASE IF EXISTS $SCRATCH_DB" -c "CREATE DATABASE $SCRATCH_DB"
pg_restore --dbname "$SCRATCH_DB" --no-owner --no-privileges --jobs 4 --exit-on-error "$WORK/latest.dump"
echo "   restored in $(took "$t")"

echo "== 3. Compare row counts (source is live, so recent writes may differ slightly)"
count_sql="SELECT string_agg(format('%s=%s', relname, n), ' ' ORDER BY relname) FROM (
  SELECT c.relname, (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I', c.relname), false, true, '')))[1]::text::bigint AS n
  FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
  WHERE s.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'domain_%') t"
psql -d "$SOURCE_DB" -Atc "$count_sql" | tr ' ' '\n' > "$WORK/source.txt"
psql -d "$SCRATCH_DB" -Atc "$count_sql" | tr ' ' '\n' > "$WORK/restored.txt"
printf '   %-45s %10s %10s\n' table source restored
join -t= "$WORK/source.txt" "$WORK/restored.txt" | while IFS== read -r table src dst; do
  mark=""; [ "$src" = "$dst" ] || mark="  <- differs"
  printf '   %-45s %10s %10s%s\n' "$table" "$src" "$dst" "$mark"
done
last=$(psql -d "$SCRATCH_DB" -Atc "SELECT name FROM django_migrations WHERE app = 'domain' ORDER BY name DESC LIMIT 1")
echo "   last domain migration in the dump: $last"
idx_sql="SELECT count(*) FROM pg_indexes WHERE schemaname = 'public'"
echo "   indexes: source $(psql -d "$SOURCE_DB" -Atc "$idx_sql"), restored $(psql -d "$SCRATCH_DB" -Atc "$idx_sql")"

if [ "${KEEP_SCRATCH:-0}" != 1 ]; then
  psql -d postgres -qc "DROP DATABASE $SCRATCH_DB"
fi
echo "== Done"
