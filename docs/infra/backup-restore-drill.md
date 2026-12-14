# Backups and restore drill (#71)

## What protects the data

| Layer | What | Recovery point |
|---|---|---|
| Managed PostgreSQL | the provider's daily backups and point-in-time recovery (DigitalOcean keeps 7 days) | any second in the last 7 days |
| `db-backup` CronJob (`infra/helm/internradar/templates/backup-cronjob.yaml`) | `pg_dump --format custom` every day at 02:00 Asia/Almaty, uploaded to S3-compatible storage, dumps older than 14 days removed | last 02:00 dump |
| CV files | stay in the private S3 bucket (MinIO locally); the bucket gets versioning on the provider side | n/a |

The CronJob copy exists so the data survives even if the database provider account is lost,
and so a restore can be rehearsed anywhere. It connects to Postgres directly, not through PgBouncer,
runs as a non-root user on a read-only file system, and checks the dump with `pg_restore --list`
before uploading it. Storage credentials come from the app Secret
(`BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`);
none are in Git.

Targets: **RPO 24 h** from the dump alone (seconds with the provider's PITR), **RTO under 15 minutes**
for the dump path (see the timings below plus redeploying the app).

## Restore drill, 14 Dec 2026

Run locally with the real commands: the dump and upload steps are the exact scripts rendered from
the Helm chart (`helm template -s templates/backup-cronjob.yaml`), run in the same images
(`postgres:16-alpine`, `pgsty/mc`) as uid 10001 with a read-only root file system, against
PostgreSQL 16 and MinIO. The restore is `infra/backup/restore-drill.sh`.

Data: a database seeded with `seed_load_test --companies 2000 --vacancies 200000 --candidates 50000`
(about 10x the data the load tests used), 180 MB on disk.

| Step | Time | Result |
|---|---|---|
| `pg_dump` (CronJob init container) | 1.3 s | 6.8 MB custom-format dump, `pg_restore --list` OK |
| Upload to S3 (`mc cp`) | 0.3 s | `db-backups/drill/internradar-20261214T210814Z.dump`, retention sweep ran |
| Download newest dump | 0.1 s | |
| `pg_restore --jobs 4` into a scratch database | 1.5 s | no errors |
| Row-count comparison | under 1 s | every `domain_*` table matches (vacancy 200,000 / 200,000, user 52,000 / 52,000, company 2,000 / 2,000) |
| Schema check | | last migration `0017_vacancy_search_indexes`, 109 of 109 indexes restored |

Output of the restore script:

```
== 1. Download the newest dump
   internradar-20261214T210814Z.dump, 6.8M, 0.1 s
== 2. Restore into internradar_restore_drill
   restored in 1.5 s
== 3. Compare row counts (source is live, so recent writes may differ slightly)
   table                                             source   restored
   domain_accountactiontoken                              0          0
   domain_application                                     0          0
   domain_application_supporting_documents                0          0
   domain_applicationstatusevent                          0          0
   domain_calendarconnection                              0          0
   domain_calendareventlink                               0          0
   domain_candidatedocument                           50000      50000
   domain_candidatefavorite                               0          0
   domain_candidateprofile                                0          0
   domain_candidatesavedsearch                            0          0
   domain_company                                      2000       2000
   domain_emaildelivery                                   0          0
   domain_employermembership                           2000       2000
   domain_employerverificationdecision                    0          0
   domain_employerverificationsubmission                  0          0
   domain_interview                                       0          0
   domain_notification                                    0          0
   domain_user                                        52000      52000
   domain_user_groups                                     0          0
   domain_user_user_permissions                           0          0
   domain_vacancy                                    200000     200000
   domain_vacancymoderationdecision                       0          0
   last domain migration in the dump: 0017_vacancy_search_indexes
   indexes: source 109, restored 109
== Done
```

The synthetic descriptions compress very well, so a real dump will be larger; even at 100x
the time stays in minutes.

## How to restore production

1. Stop writes: `kubectl -n prod scale deploy/internradar-api deploy/internradar-worker --replicas=0`.
2. Choose the source:
   - Seconds-level loss (bad migration, deleted rows): the provider's point-in-time restore into a
     **new** cluster, then point the `DB_HOST` in the Secret at it.
   - Provider unavailable or account lost: run `infra/backup/restore-drill.sh` with
     `KEEP_SCRATCH=1` and `SCRATCH_DB=internradar` against the new server.
3. `helm upgrade` runs migrations (pre-upgrade hook), then scale back up. The HPA takes over.
4. Check `/api/health/`, the Grafana dashboard, and one search and one sign-in by hand.
5. Write a postmortem (`docs/infra/`), even for a drill that went wrong.

## Repeat

Run the drill again after each schema change that touches a large table and at least once a month:

```bash
PGHOST=... PGUSER=... PGPASSWORD=... SOURCE_DB=internradar \
BACKUP_S3_ENDPOINT=... BACKUP_S3_BUCKET=... BACKUP_S3_ACCESS_KEY_ID=... \
BACKUP_S3_SECRET_ACCESS_KEY=... BACKUP_PREFIX=db-backups/prod \
infra/backup/restore-drill.sh
```
