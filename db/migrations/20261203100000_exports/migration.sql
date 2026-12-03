-- add-data-export task 1.6 - the table `exports` (owner EX9 = B and "new exports table = A", 26/Nov/2026,
-- point-sdd #40 comment 7187339641 item 1; a locked DB Part 8 edit that the consolidation records). One row per
-- accepted background export: the request, its filter and the business date of its file name. It is deleted with
-- the file by `exports.purge`. Additive: no existing table changes. No foreign key to pgboss. Hand-written.
-- Rollback = DROP TABLE "exports".

CREATE TABLE "exports" (
  "id" uuid PRIMARY KEY,
  "requested_by_user_id" uuid NOT NULL REFERENCES "users" ("id"),
  "kind" varchar(30) NOT NULL,
  "key" varchar(64),
  "format" varchar(10) NOT NULL,
  "query" jsonb NOT NULL,
  "branch_id" uuid REFERENCES "branches" ("id"),
  "size" varchar(10),
  "language" smallint NOT NULL,
  "row_count" integer,
  "error_params" jsonb,
  "requested_at" timestamptz NOT NULL,
  "business_date" date NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "exports_kind_chk" CHECK ("kind" IN ('report', 'list', 'booking_qr_poster', 'attendance_qr_poster')),
  CONSTRAINT "exports_format_chk" CHECK ("format" IN ('csv', 'xlsx', 'pdf')),
  CONSTRAINT "exports_language_chk" CHECK ("language" IN (1, 2)),
  CONSTRAINT "exports_row_count_chk" CHECK ("row_count" IS NULL OR "row_count" >= 0)
);

CREATE INDEX ON "exports" ("requested_by_user_id", "created_at");

COMMENT ON TABLE "exports" IS 'add-data-export D5 / D6 - one row per accepted background export (job export.run); deleted with its file by exports.purge';

COMMENT ON COLUMN "exports"."query" IS 'what the user typed in the screen filters (a phone search included); never read by the audit row in full (P8-RULE-20)';

COMMENT ON COLUMN "exports"."business_date" IS 'the Myanmar date of requested_at - the date of the file name, kept when the job runs after midnight';

COMMENT ON COLUMN "exports"."error_params" IS 'numeric context of a failed export code (max_days, row_count, max_rows); numbers only';
