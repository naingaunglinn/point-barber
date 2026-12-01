import {
  CATALOGUE_CODE_PREFIX,
  type PatternSet,
  type PatternSetWrite,
  patternSetWriteSchema,
} from '@point/shared';

// The weekly pattern editor's form model (AD-SCH-01 · AD-FORM-04 · add-schedule-patterns design D9 · task 6.3 /
// 6.4): one draft of the seven weekdays, the body P2.PAT.02 takes, and the field errors — the schema's own
// issues and the API's `errors[]` — as `Fieldwise` entries keyed by weekday and segment.

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export interface DraftSegment {
  /** A stable key for React; never sent. */
  readonly key: string;
  readonly branch_id: string | null;
  readonly start_time: string | null;
  readonly end_time: string | null;
}

/** `day_of_week` 1 Mon … 7 Sun → its segments, in the order the user entered them. */
export type DraftDays = Readonly<Record<number, readonly DraftSegment[]>>;

export interface Draft {
  readonly from: string | null;
  readonly until: string | null;
  readonly days: DraftDays;
}

let counter = 0;
export const newSegment = (
  branchId: string | null = null,
  start: string | null = null,
  end: string | null = null,
): DraftSegment => ({
  key: `segment-${String(counter++)}`,
  branch_id: branchId,
  start_time: start,
  end_time: end,
});

/** The editor's first state: the set effective today as the base, "From" opening on tomorrow (owner PT3). */
export function draftOf(set: PatternSet | undefined, tomorrow: string): Draft {
  const days: Record<number, readonly DraftSegment[]> = {};
  for (const day of set?.days ?? []) {
    days[day.day_of_week] = day.segments.map((segment) =>
      newSegment(segment.branch_id, segment.start_time, segment.end_time),
    );
  }
  return { from: tomorrow, until: null, days };
}

/** The draft as a comparable text, without the React keys — the dirty check of the unsaved-changes guard. */
export const snapshotOf = (draft: Draft): string =>
  JSON.stringify([
    draft.from,
    draft.until,
    WEEKDAYS.map((day) =>
      (draft.days[day] ?? []).map((s) => [s.branch_id, s.start_time, s.end_time]),
    ),
  ]);

/** A field error: the catalogue code, its params and the draft position it belongs to. */
export interface PatternFieldError {
  readonly code: string;
  readonly params?: Readonly<Record<string, unknown>>;
  /** Where it shows: the segment (weekday, index), or one of the two dates. */
  readonly at: { readonly day: number; readonly index: number } | 'from' | 'until';
  readonly field?: 'branch_id' | 'start_time' | 'end_time';
}

export interface PatternBody {
  readonly body: PatternSetWrite;
  /** `days[i]` of the body → its weekday, so an error of the API finds its segment. */
  readonly weekdays: readonly number[];
}

/** The body of the save, or null while a chosen segment still lacks its branch or one of its times. */
export function bodyOf(draft: Draft): PatternBody | null {
  const weekdays: number[] = [];
  const days: PatternSetWrite['days'] = [];
  for (const day of WEEKDAYS) {
    const segments = draft.days[day] ?? [];
    if (segments.length === 0) continue;
    const full = segments.flatMap((s) =>
      s.branch_id === null || s.start_time === null || s.end_time === null
        ? []
        : [{ branch_id: s.branch_id, start_time: s.start_time, end_time: s.end_time }],
    );
    if (full.length !== segments.length || draft.from === null) return null;
    weekdays.push(day);
    days.push({ day_of_week: day, segments: full });
  }
  if (draft.from === null) return null;
  return { body: { effective_from: draft.from, effective_to: draft.until, days }, weekdays };
}

/** What a segment still lacks, as `required` errors under it (AD-FORM-04). */
export function missingOf(draft: Draft): PatternFieldError[] {
  const errors: PatternFieldError[] = [];
  if (draft.from === null) errors.push({ code: 'required', at: 'from' });
  for (const day of WEEKDAYS) {
    (draft.days[day] ?? []).forEach((s, index) => {
      const at = { day, index };
      if (s.branch_id === null) errors.push({ code: 'required', at, field: 'branch_id' });
      if (s.start_time === null) errors.push({ code: 'required', at, field: 'start_time' });
      if (s.end_time === null) errors.push({ code: 'required', at, field: 'end_time' });
    });
  }
  return errors;
}

interface WireError {
  readonly field: string;
  readonly code: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

const FIELD = /^days\[(\d+)\]\.segments\[(\d+)\](?:\.(branch_id|start_time|end_time))?$/;

/** A field of the API (`days[0].segments[1].end_time`, `effective_to`) → where it shows in the draft. */
export function errorOf(wire: WireError, weekdays: readonly number[]): PatternFieldError | null {
  const params = wire.params === undefined ? {} : { params: wire.params };
  if (wire.field === 'effective_to') return { code: wire.code, ...params, at: 'until' };
  if (wire.field === 'effective_from') return { code: wire.code, ...params, at: 'from' };
  const match = FIELD.exec(wire.field);
  const day = weekdays[Number(match?.[1])];
  if (match === null || day === undefined) return null;
  const field = match[3] as 'branch_id' | 'start_time' | 'end_time' | undefined;
  return {
    code: wire.code,
    ...params,
    at: { day, index: Number(match[2]) },
    ...(field === undefined ? {} : { field }),
  };
}

/**
 * The refusals the shared schema already knows (`end_before_start`, `segment_overlap`), found before the
 * request — the same codes and fields the API answers with (API-ERR-03).
 */
export function schemaErrorsOf(body: PatternBody): PatternFieldError[] {
  const result = patternSetWriteSchema.safeParse(body.body);
  if (result.success) return [];
  return result.error.issues.flatMap((issue) => {
    if (!issue.message.startsWith(CATALOGUE_CODE_PREFIX)) return [];
    const field = issue.path
      .map((part, i) =>
        typeof part === 'number' ? `[${String(part)}]` : `${i === 0 ? '' : '.'}${String(part)}`,
      )
      .join('');
    const found = errorOf(
      { field, code: issue.message.slice(CATALOGUE_CODE_PREFIX.length) },
      body.weekdays,
    );
    return found === null ? [] : [found];
  });
}
