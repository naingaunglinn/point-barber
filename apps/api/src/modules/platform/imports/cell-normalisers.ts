import { normalizePhone } from '@point/shared';

import type { ImportCell } from '../files/tabular-reader.js';

// The cell normalisers of the import validate phase (add-data-import design D3 · P8-RULE-07 · DI10 · DI11 ·
// P3-RULE-01 · API-DATA-02). Pure functions: each returns `{ value }` or `{ error: message_key }`. An empty
// cell is absent (`{ value: null }`), except yes / no where it is `n`. The owning schema decides whether a
// value is required and its bounds. No `parseFloat`, no `Number.parseFloat` (AD-IMPL-05).

export type CellResult<T> = { readonly value: T } | { readonly error: string };

const INVALID = { error: 'invalid_type' } as const;
const PHONE_INVALID = { error: 'phone_invalid' } as const;

const YES = new Set(['y', 'yes', 'true', '1']);
const NO = new Set(['n', 'no', 'false', '0']);
const MONEY = /^(?:\d{1,3}(?:,\d{3})+|\d+)$/;
const DIGITS = /^\d+$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SHORT_DATE = /^(\d{2})\/([A-Za-z]{3})\/(\d{4})$/;
const PHONE_CHARS = /^\+?[0-9 -]+$/;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Excel counts days from 1899-12-30 (the 1900 leap-year bug is already in it from serial 61). */
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
const FIRST_SERIAL = 61;
const LAST_SERIAL = 2_958_465; // 9999-12-31
const DAY_MS = 86_400_000;

/** A cell of any kind as trimmed text: an XLSX number reads as its digits (`5000`, `5000.5`). */
function trimmed(cell: ImportCell): string {
  return String(cell).trim();
}

function isCalendarDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function isoDate(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The blank-row rule (DI11): every cell empty — the row is skipped and not counted. */
export function isBlankRow(cells: readonly ImportCell[]): boolean {
  return cells.every((cell) => trimmed(cell) === '');
}

export const CellNormalisers = {
  /** Trim; empty is absent. NFC is not applied (Myanmar text is stored as received). */
  text(cell: ImportCell): CellResult<string | null> {
    const text = trimmed(cell);
    return { value: text === '' ? null : text };
  },

  /** `y`, `yes`, `true`, `1` / `n`, `no`, `false`, `0`, any case; empty is `n`; anything else is an error. */
  yesNo(cell: ImportCell): CellResult<boolean> {
    const text = trimmed(cell).toLowerCase();
    if (text === '' || NO.has(text)) return { value: false };
    return YES.has(text) ? { value: true } : INVALID;
  },

  /** Digits only, no sign, no decimal. */
  integer(cell: ImportCell): CellResult<number | null> {
    const text = trimmed(cell);
    if (text === '') return { value: null };
    if (!DIGITS.test(text)) return INVALID;
    const value = Number(text);
    return Number.isSafeInteger(value) ? { value } : { error: 'too_big' };
  },

  /** Whole MMK: digits, optional thousands commas (`5,000`); a decimal, a sign, a space or `1,00` is an error. */
  money(cell: ImportCell): CellResult<number | null> {
    const text = trimmed(cell);
    if (text === '') return { value: null };
    if (!MONEY.test(text)) return INVALID;
    const value = Number(text.replaceAll(',', ''));
    return Number.isSafeInteger(value) ? { value } : { error: 'too_big' };
  },

  /**
   * `YYYY-MM-DD`, `DD/MMM/YYYY` (English month abbreviations) or an XLSX date serial (a `number`, read as
   * the date it shows) → a business date `YYYY-MM-DD`. Any other form, `5/10/2026` included, is an error.
   */
  date(cell: ImportCell): CellResult<string | null> {
    if (typeof cell === 'number') {
      if (!Number.isFinite(cell) || cell < FIRST_SERIAL || cell >= LAST_SERIAL + 1) return INVALID;
      const day = new Date(EXCEL_EPOCH_MS + Math.floor(cell) * DAY_MS);
      return { value: isoDate(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()) };
    }
    const text = trimmed(cell);
    if (text === '') return { value: null };
    const iso = ISO_DATE.exec(text);
    if (iso !== null) {
      const [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
      return isCalendarDate(year, month, day) ? { value: isoDate(year, month, day) } : INVALID;
    }
    const short = SHORT_DATE.exec(text);
    if (short !== null) {
      const month = MONTHS.indexOf((short[2] ?? '').toLowerCase()) + 1;
      const [year, day] = [Number(short[3]), Number(short[1])];
      return month > 0 && isCalendarDate(year, month, day)
        ? { value: isoDate(year, month, day) }
        : INVALID;
    }
    return INVALID;
  },

  /**
   * Customers only: ASCII digits, spaces, `-` and a leading `+` (Myanmar digits are not converted, D-PLT-05),
   * then `normalizePhone` → E.164. A numeric XLSX cell (a `number`) does not start with `0` or `+`, so it is
   * never a phone. Employees' and suppliers' phones are stored as typed (`CellNormalisers.text`).
   */
  phone(cell: ImportCell): CellResult<string | null> {
    if (typeof cell === 'number') return PHONE_INVALID;
    const text = trimmed(cell);
    if (text === '') return { value: null };
    if (!PHONE_CHARS.test(text)) return PHONE_INVALID;
    const phone = normalizePhone(text);
    return phone === 'phone_invalid' ? PHONE_INVALID : { value: phone };
  },

  /** Trim and lower-case; the owning schema decides `email_invalid`. */
  email(cell: ImportCell): CellResult<string | null> {
    const text = trimmed(cell).toLowerCase();
    return { value: text === '' ? null : text };
  },

  /** `;` separated, each item trimmed, empty items dropped. */
  list(cell: ImportCell): CellResult<string[]> {
    return {
      value: trimmed(cell)
        .split(';')
        .map(trimmed)
        .filter((item) => item !== ''),
    };
  },
};
