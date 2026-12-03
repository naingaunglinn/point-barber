#!/bin/sh
# Creates / updates the role point_app (design D4.4). Used by the postgres image's init
# directory, CI job db and docs/ops/install.md. Reads POINT_APP_DB_PASSWORD from the
# environment and passes it to 00-roles.sql as a psql variable — the init directory cannot.
# Connection: POSTGRES_USER / POSTGRES_DB (+ the usual PGHOST / PGPORT / PGPASSWORD).
# Must stay executable (git mode 100755): the postgres entrypoint *sources* a non-executable
# .sh, and `set -eu` would then leak into its shell.
set -eu

: "${POINT_APP_DB_PASSWORD:?POINT_APP_DB_PASSWORD is required}"

if [ -z "${ROLES_SQL:-}" ]; then
  script_dir=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE:-$0}")" && pwd)
  ROLES_SQL="$script_dir/00-roles.sql"
fi

# The role point_backup (add-backup-restore) only when its password is given; the migrate step creates it anyway.
backup_args=
if [ -n "${POINT_BACKUP_DB_PASSWORD:-}" ]; then
  backup_args="-v backup_password=$POINT_BACKUP_DB_PASSWORD"
fi

# shellcheck disable=SC2086 # backup_args is empty or one -v argument (the password is URL-safe: no spaces)
psql -X -v ON_ERROR_STOP=1 \
  --username "${POSTGRES_USER:-postgres}" \
  --dbname "${POSTGRES_DB:-postgres}" \
  -v app_password="$POINT_APP_DB_PASSWORD" \
  $backup_args \
  -f "$ROLES_SQL"
