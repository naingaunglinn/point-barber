-- add-data-export task 1.6 - DB Part 8 v1.3 (owner EX9 = B, point-sdd #40 comment 7181866383 item 15; codes:
-- owner answer of 03/Dec/2026; point-sdd #89): the table `exports`, one row per accepted background export -
-- the request, its filter and the business date of its file name - deleted with the file by `exports.purge`.
-- Additive: no existing table changes; no foreign key to pgboss. Hand-written; the table, index, foreign keys
-- and CHECKs are copied from point-sdd docs/db/_generated-tables-part1-8.sql and
-- part8-system-website-v1-constraints.sql (v1.3). Rollback = DROP TABLE "exports".

CREATE TABLE "exports" (
  "id" uuid PRIMARY KEY,
  "requested_by_user_id" uuid NOT NULL,
  "kind" smallint NOT NULL,
  "key" varchar(60),
  "format" smallint NOT NULL,
  "query" jsonb NOT NULL,
  "branch_id" uuid,
  "size" smallint,
  "language" smallint NOT NULL,
  "row_count" integer,
  "error_params" jsonb,
  "requested_at" timestamptz NOT NULL,
  "business_date" date NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT (now())
);

CREATE INDEX ON "exports" ("requested_by_user_id", "created_at");

COMMENT ON TABLE "exports" IS 'v1.3 (owner EX9 = B - add-data-export D5 / D6) - the export''s own row: the job data is { export_id } and nothing else, the filter lives here. Written in the request''s own transaction with the audit row and Jobs.send (the 202 path) · no foreign key to pgboss.job · the file is an attachments row (entity_type = ''exports'') · deleted with its file by exports.purge (24 h clock) · status, completed_at and expires_at are not stored - they come from the job and the attachment';

COMMENT ON COLUMN "exports"."id" IS 'UUIDv7 = the pg-boss job id of export.run';

COMMENT ON COLUMN "exports"."kind" IS '1 REPORT · 2 LIST · 3 BOOKING_QR_POSTER · 4 ATTENDANCE_QR_POSTER (ExportCreate - owner 03/Dec/2026) - CHECK · append-only';

COMMENT ON COLUMN "exports"."key" IS 'The registered key of the kind (customers, sales, barber_performance …) · NULL for a poster';

COMMENT ON COLUMN "exports"."format" IS '1 CSV · 2 XLSX · 3 PDF (ExportCreate - owner 03/Dec/2026) - CHECK · append-only';

COMMENT ON COLUMN "exports"."query" IS 'What the user typed in the screen filters, a phone search included · no token, no URL';

COMMENT ON COLUMN "exports"."branch_id" IS 'The poster branch · NULL when the kind has none';

COMMENT ON COLUMN "exports"."size" IS 'Poster page size: 1 A5 · 2 A6 (owner 03/Dec/2026) - CHECK · append-only · NULL for a list or a report';

COMMENT ON COLUMN "exports"."language" IS '1 MY · 2 EN (D-DB-03 style, P8-RULE-08)';

COMMENT ON COLUMN "exports"."row_count" IS 'The count of the request, set from the 202 on · NULL for a poster';

COMMENT ON COLUMN "exports"."error_params" IS 'Numeric context of a failed export code: max_days, row_count, max_rows · NULL otherwise';

COMMENT ON COLUMN "exports"."requested_at" IS 'The instant of the request';

COMMENT ON COLUMN "exports"."business_date" IS 'MMT date of requested_at (D-PLT-15) - the date of the file name, so a request at 11:55 PM that runs at 12:02 AM keeps its name';

COMMENT ON COLUMN "exports"."created_at" IS 'Start of the 24 h clock of a queued or failed export';

ALTER TABLE "exports" ADD FOREIGN KEY ("requested_by_user_id") REFERENCES "users" ("id") DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "exports" ADD FOREIGN KEY ("branch_id") REFERENCES "branches" ("id") DEFERRABLE INITIALLY IMMEDIATE;

-- Codes (owner answer of 03/Dec/2026: number codes everywhere, D-DB-03 / API-DATA-04; append-only).
ALTER TABLE exports ADD CONSTRAINT exports_kind_chk CHECK (kind IN (1, 2, 3, 4));   -- 1 REPORT · 2 LIST · 3 BOOKING_QR_POSTER · 4 ATTENDANCE_QR_POSTER
ALTER TABLE exports ADD CONSTRAINT exports_format_chk CHECK (format IN (1, 2, 3));   -- 1 CSV · 2 XLSX · 3 PDF
ALTER TABLE exports ADD CONSTRAINT exports_language_chk CHECK (language IN (1, 2));   -- 1 MY · 2 EN
ALTER TABLE exports ADD CONSTRAINT exports_size_chk CHECK (size IN (1, 2));     -- 1 A5 · 2 A6 · NULL passes
-- D-PLT-15 (design D5): business_date = the MMT date of requested_at
ALTER TABLE exports ADD CONSTRAINT exports_business_date_chk
  CHECK (business_date = (requested_at AT TIME ZONE 'Asia/Yangon')::date);
