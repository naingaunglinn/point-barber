import { ErrorCode } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { ProblemException } from './problem.exception.js';
import { zawgyiCheck } from './zawgyi-check.js';

// add-employee-management task 3.4 — the shared Zawgyi check (API-SHAPE-05): Zawgyi text is refused with one
// `errors[]` item per member; Unicode, Latin text, null, absent and blank members pass.
const ZAWGYI = 'အမွတ္ ၃၊ စမ္းသပ္လမ္း';
const UNICODE = 'မသီရိ';

function refusal(members: Parameters<typeof zawgyiCheck>[0]): ProblemException {
  try {
    zawgyiCheck(members);
  } catch (error) {
    if (error instanceof ProblemException) return error;
    throw error;
  }
  throw new Error('zawgyiCheck did not refuse');
}

describe('zawgyiCheck', () => {
  it('passes Unicode, Latin text, null, absent and blank members', () => {
    expect(() =>
      zawgyiCheck({
        name_mm: UNICODE,
        name_en: 'Ma Thiri',
        notes: null,
        other: undefined,
        blank: '',
      }),
    ).not.toThrow();
  });

  it('refuses Zawgyi text with 400 zawgyi_text and one item per member, in the order given', () => {
    const problem = refusal({ name_mm: ZAWGYI, name_en: 'Ma Thiri', internal_notes: ZAWGYI });
    expect([problem.code, problem.status]).toStrictEqual([ErrorCode.ZAWGYI_TEXT, 400]);
    expect(problem.options.errors).toStrictEqual([
      { field: 'name_mm', code: ErrorCode.ZAWGYI_TEXT },
      { field: 'internal_notes', code: ErrorCode.ZAWGYI_TEXT },
    ]);
  });
});
