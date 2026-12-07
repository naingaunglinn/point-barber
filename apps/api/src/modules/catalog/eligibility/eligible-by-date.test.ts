import { describe, expect, it } from 'vitest';

import { type EligibilityRow, eligibilityByDate } from './eligible-by-date.js';

const row = (
  over: Partial<EligibilityRow> & Pick<EligibilityRow, 'employee_id' | 'service_id'>,
) => ({
  effective_from: '2026-09-01',
  effective_to: null,
  home_allowed: false,
  ...over,
});

describe('eligibilityByDate (P2-RULE-06 · D-EMP-05)', () => {
  const rows = [
    row({ employee_id: 'b', service_id: 'haircut' }),
    row({ employee_id: 'b', service_id: 'shave', effective_to: '2026-10-09' }),
    row({ employee_id: 'a', service_id: 'haircut', home_allowed: true }),
    row({ employee_id: 'a', service_id: 'shave', effective_from: '2026-10-07' }),
  ];
  const ask = (home: boolean, ids = ['haircut', 'shave']) =>
    eligibilityByDate(rows, { service_ids: ids, home, from: '2026-10-06', to: '2026-10-10' });

  it('needs a row for every service, effective that day (both ends inclusive)', () => {
    const days = ask(false);
    expect(days.get('2026-10-06')?.eligible).toStrictEqual(['b']);
    expect(days.get('2026-10-07')?.eligible).toStrictEqual(['a', 'b']);
    expect(days.get('2026-10-09')?.eligible).toStrictEqual(['a', 'b']);
    expect(days.get('2026-10-10')?.eligible).toStrictEqual(['a']);
  });

  it('keeps the services each employee holds, for the unqualified reasons', () => {
    const day = ask(false).get('2026-10-06');
    expect([...(day?.services.get('a') ?? [])]).toStrictEqual(['haircut']);
    expect([...(day?.services.get('b') ?? [])].sort()).toStrictEqual(['haircut', 'shave']);
  });

  it('at HOME every row needs home_allowed', () => {
    const days = ask(true, ['haircut']);
    expect(days.get('2026-10-06')?.eligible).toStrictEqual(['a']);
    expect(ask(true).get('2026-10-08')?.eligible).toStrictEqual([]);
  });

  it('has an entry for every date of the range, also with no rows', () => {
    const days = eligibilityByDate([], {
      service_ids: ['haircut'],
      home: false,
      from: '2026-10-06',
      to: '2026-10-07',
    });
    expect([...days.keys()]).toStrictEqual(['2026-10-06', '2026-10-07']);
    expect(days.get('2026-10-06')?.eligible).toStrictEqual([]);
  });
});
