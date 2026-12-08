import { EXPORT_STATUSES, type ExportDto, ErrorCode, toMmtIso } from '@point/shared';

import type { ExportJobItem } from '../repositories/export-jobs.repository.js';

// What *My exports* shows (P8.EXP.02 / 03 · design D6 · D9): status from the job, file from the live attachment.

const HOUR_MS = 3_600_000;
const KNOWN_CODES: ReadonlySet<string> = new Set(Object.values(ErrorCode));

export type ExportStatus = (typeof EXPORT_STATUSES)[number];

/** The instant after which the export is no longer live (this instant is still live). */
export function expiryOf(item: ExportJobItem): Date {
  const basis = item.file?.uploaded_at ?? item.row.created_at;
  return new Date(basis.getTime() + 24 * HOUR_MS);
}

export const isLive = (item: ExportJobItem, now: Date): boolean =>
  now.getTime() <= expiryOf(item).getTime();

// Free text never leaves here: a message that is not a registered code is `internal_error`.
const codeIn = (value: unknown): string =>
  typeof value === 'string' && KNOWN_CODES.has(value) ? value : ErrorCode.INTERNAL_ERROR;

/**
 * created / retry = queued, active = running, completed = completed (unless it returned an `error_code`),
 * failed = failed with the registered code in its message; any other state is failed / `internal_error`.
 */
export function stateOf(item: ExportJobItem): { status: ExportStatus; error_code: string | null } {
  const output = item.job_output;
  switch (item.job_state) {
    case 'created':
    case 'retry':
      return { status: 'queued', error_code: null };
    case 'active':
      return { status: 'running', error_code: null };
    case 'completed':
      return typeof output?.['error_code'] === 'string'
        ? { status: 'failed', error_code: codeIn(output['error_code']) }
        : { status: 'completed', error_code: null };
    case 'failed':
      return { status: 'failed', error_code: codeIn(output?.['message']) };
    default:
      return { status: 'failed', error_code: ErrorCode.INTERNAL_ERROR };
  }
}

export function toExportDto(item: ExportJobItem): ExportDto {
  const { status, error_code } = stateOf(item);
  const { row } = item;
  const file = status === 'completed' ? item.file : null;
  return {
    id: row.id,
    kind: row.kind,
    key: row.key,
    format: row.format,
    status,
    row_count: row.row_count,
    truncated: item.job_output?.['truncated'] === true,
    file_name: file?.file_name ?? null,
    size_bytes: file?.size_bytes ?? null,
    error_code,
    error_params: error_code === null ? null : row.error_params,
    created_at: toMmtIso(row.created_at),
    completed_at: file === null ? null : toMmtIso(file.uploaded_at),
    expires_at: toMmtIso(expiryOf(item)),
  };
}
