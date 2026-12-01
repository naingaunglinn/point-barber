import { SaleItemLineType } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { type ApprovableLine, approvedLineIds } from './approved-lines.js';

// add-discount-requests task 1.3 — "The approved discount is computed on the lines that existed at the
// decision" (P4-RULE-06 · owner B7 d): the boundary cases of `created_at ≤ decided_at`, a removed line
// and a transport line. Today is 05/Oct/2026 (Asia/Yangon, +06:30).

const DECIDED = new Date('2026-10-05T10:15:00.000+06:30');
const at = (time: string) => new Date(`2026-10-05T${time}+06:30`);

const line = (id: string, members: Partial<ApprovableLine> = {}): ApprovableLine => ({
  id,
  line_type: SaleItemLineType.SERVICE,
  created_at: at('10:05:00.000'),
  removed_at: null,
  ...members,
});

describe('approvedLineIds', () => {
  it('a line created at the decision instant counts', () => {
    expect(approvedLineIds([line('a', { created_at: at('10:15:00.000') })], DECIDED)).toEqual([
      'a',
    ]);
  });

  it('a line created one millisecond later does not', () => {
    expect(approvedLineIds([line('a', { created_at: at('10:15:00.001') })], DECIDED)).toEqual([]);
  });

  it('a line created one millisecond earlier counts', () => {
    expect(approvedLineIds([line('a', { created_at: at('10:14:59.999') })], DECIDED)).toEqual([
      'a',
    ]);
  });

  it('a removed line does not count, even when it existed at the decision', () => {
    expect(approvedLineIds([line('a', { removed_at: at('10:10:00.000') })], DECIDED)).toEqual([]);
  });

  it('a transport line never counts', () => {
    expect(
      approvedLineIds([line('t', { line_type: SaleItemLineType.TRANSPORT_FEE })], DECIDED),
    ).toEqual([]);
  });

  it('a product line counts like a service line (OPEN-36)', () => {
    expect(approvedLineIds([line('p', { line_type: SaleItemLineType.PRODUCT })], DECIDED)).toEqual([
      'p',
    ]);
  });

  it('keeps the order of the lines and drops only the others (Haircut, Shave added after)', () => {
    const lines = [
      line('haircut'),
      line('wash', { removed_at: at('10:12:00.000') }),
      line('shave', { created_at: at('10:20:00.000') }),
      line('fee', { line_type: SaleItemLineType.TRANSPORT_FEE }),
      line('product', { created_at: at('10:15:00.000') }),
    ];
    expect(approvedLineIds(lines, DECIDED)).toEqual(['haircut', 'product']);
  });

  it('no lines → no ids', () => {
    expect(approvedLineIds([], DECIDED)).toEqual([]);
  });

  // A seeded property check over random line sets (no new dependency): the result is exactly the
  // lines that are live, not transport and not later than the decision, in order, without duplicates.
  it('equals the rule on 200 random line sets', () => {
    let seed = 20261005;
    const next = (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % max;
    };
    for (let round = 0; round < 200; round += 1) {
      const decided = new Date(DECIDED.getTime() + (next(5) - 2) * 1000);
      const lines = Array.from({ length: next(8) }, (_, index) =>
        line(`l${index}`, {
          line_type: [1, 2, 3][next(3)] ?? 1,
          created_at: new Date(decided.getTime() + (next(5) - 2)),
          removed_at: next(4) === 0 ? decided : null,
        }),
      );
      const expected = lines
        .filter(
          (l) =>
            l.removed_at === null &&
            l.line_type !== 3 &&
            l.created_at.getTime() <= decided.getTime(),
        )
        .map((l) => l.id);
      const result = approvedLineIds(lines, decided);
      expect(result).toEqual(expected);
      expect(new Set(result).size).toBe(result.length);
    }
  });
});
