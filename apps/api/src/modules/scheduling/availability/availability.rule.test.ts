import { mmtTimeOfDay } from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  type DayStarts,
  type Interval,
  type Lengths,
  blockMinutes,
  dayState,
  firstSlotAt,
  freeStarts,
  gridStarts,
  mergeTouching,
  nextAvailableAt,
  startTimes,
  subtract,
  unionStarts,
  visitBusy,
} from './availability.rule.js';

// add-availability-lookup tasks 2.1 – 2.3 and 2.5 — the pure rule (design D6 · D9): half-open intervals, the
// slot grid from 00:00 MMT, the first start strictly after now, summed buffers, home travel, lunch breaks,
// the visit estimate, the union with each barber's own lengths and the day states. Times are instants (+06:30);
// the numbers are the spec scenarios (Ko Aung, Ko Min, B3, Monday 05/Oct/2026 10:00 AM). This suite also runs
// under TZ=UTC, TZ=Asia/Yangon and TZ=America/Los_Angeles (`pnpm --filter api test:zones`).
const mmt = (local: string): number => Date.parse(`${local}+06:30`);
const span = (date: string, from: string, to: string): Interval => ({
  start: mmt(`${date}T${from}:00`),
  end: mmt(`${date}T${to}:00`),
});
/** The starts as `HH:mm` Myanmar times, which the scenarios quote. */
const clock = (starts: readonly number[]): string[] => starts.map((s) => mmtTimeOfDay(new Date(s)));

const NOW = mmt('2026-10-05T10:00:00');
const SHIFT = span('2026-10-06', '09:00', '21:00');
const HAIRCUT: Lengths = { travel: 0, duration: 30, buffer: 0 };
const grid = (overrides: Partial<Parameters<typeof gridStarts>[0]> = {}): number[] =>
  gridStarts({
    date: '2026-10-06',
    interval: 15,
    free: [SHIFT],
    lengths: HAIRCUT,
    now: NOW,
    ...overrides,
  });

describe('add-availability-lookup · mergeTouching and subtract — half-open intervals (D-BKG-07 · CG-TIME-04)', () => {
  it('touching and overlapping intervals merge; apart ones stay; the result is in time order', () => {
    const merged = mergeTouching([
      span('2026-10-07', '13:00', '21:00'),
      span('2026-10-07', '09:00', '13:00'),
      span('2026-10-07', '20:00', '21:00'),
    ]);
    expect(merged).toStrictEqual([span('2026-10-07', '09:00', '21:00')]);
    expect(
      mergeTouching([span('2026-10-07', '14:00', '21:00'), span('2026-10-07', '09:00', '13:00')]),
    ).toStrictEqual([span('2026-10-07', '09:00', '13:00'), span('2026-10-07', '14:00', '21:00')]);
  });

  it('an empty or reversed interval is dropped', () => {
    const empty = span('2026-10-07', '09:00', '09:00');
    const reversed = { start: empty.start + 1, end: empty.start };
    expect(mergeTouching([empty, reversed])).toStrictEqual([]);
  });

  it('a busy interval that only touches leaves the free interval whole', () => {
    const free = [span('2026-10-06', '09:00', '21:00')];
    expect(subtract(free, [span('2026-10-06', '08:00', '09:00')])).toStrictEqual(free);
    expect(subtract(free, [span('2026-10-06', '21:00', '22:00')])).toStrictEqual(free);
  });

  it('a busy interval inside splits it; one over an end trims it; one over all removes it', () => {
    const free = [span('2026-10-06', '09:00', '21:00')];
    expect(subtract(free, [span('2026-10-06', '14:00', '14:35')])).toStrictEqual([
      span('2026-10-06', '09:00', '14:00'),
      span('2026-10-06', '14:35', '21:00'),
    ]);
    expect(subtract(free, [span('2026-10-06', '08:00', '10:00')])).toStrictEqual([
      span('2026-10-06', '10:00', '21:00'),
    ]);
    expect(subtract(free, [span('2026-10-06', '20:00', '23:00')])).toStrictEqual([
      span('2026-10-06', '09:00', '20:00'),
    ]);
    expect(subtract(free, [span('2026-10-06', '00:00', '23:59')])).toStrictEqual([]);
  });

  it('overlapping and touching busy intervals work as one, and one busy interval can span two free ones', () => {
    const free = [span('2026-10-06', '09:00', '13:00'), span('2026-10-06', '14:00', '21:00')];
    expect(
      subtract(free, [span('2026-10-06', '12:00', '12:30'), span('2026-10-06', '12:30', '14:30')]),
    ).toStrictEqual([span('2026-10-06', '09:00', '12:00'), span('2026-10-06', '14:30', '21:00')]);
  });
});

describe('add-availability-lookup · gridStarts — the slot grid and the first start after now (D-BKG-07 · D-BKG-23)', () => {
  it('Scenario: a full 9:00 AM – 9:00 PM shift on a 15-minute grid has 47 starts, 9:00 AM … 8:30 PM', () => {
    const starts = clock(grid());
    expect(starts).toHaveLength(47);
    expect([starts[0], starts.at(-1)]).toStrictEqual(['09:00', '20:30']);
  });

  it('Scenario: the first start is strictly after now — 10:00:00 → 10:15, 09:59:59 → 10:00, 10:00:01 → 10:15', () => {
    const today = { date: '2026-10-05', free: [span('2026-10-05', '09:00', '21:00')] };
    const first = (now: string, interval = 15) =>
      clock(grid({ ...today, interval, now: mmt(now) }))[0];
    expect(first('2026-10-05T10:00:00')).toBe('10:15');
    expect(first('2026-10-05T09:59:59')).toBe('10:00');
    expect(first('2026-10-05T10:00:01')).toBe('10:15');
    expect(clock(grid({ ...today, now: mmt('2026-10-05T10:00:00') }))).toHaveLength(42);
    expect(clock(grid({ ...today, now: mmt('2026-10-05T09:59:59') }))).toHaveLength(43);
    expect(first('2026-10-05T10:00:00', 5)).toBe('10:05');
  });

  it('now at the last start (8:30 PM) leaves none that day; a later date is not cut by now', () => {
    expect(
      grid({
        date: '2026-10-05',
        free: [span('2026-10-05', '09:00', '21:00')],
        now: mmt('2026-10-05T20:30:00'),
      }),
    ).toStrictEqual([]);
    expect(grid({ now: mmt('2026-10-05T20:30:00') })).toHaveLength(47);
  });

  it('Scenario: a 5-minute grid with a 10-minute buffer — 8:20 PM fits (ends 9:00 PM), 8:25 PM does not', () => {
    const starts = clock(grid({ interval: 5, lengths: { travel: 0, duration: 30, buffer: 10 } }));
    expect(starts.at(-1)).toBe('20:20');
    expect(starts).not.toContain('20:25');
  });

  it('Scenario: a 30-minute grid has 24 starts, 9:00 AM, 9:30 AM … 8:30 PM', () => {
    const starts = clock(grid({ interval: 30 }));
    expect(starts).toHaveLength(24);
    expect(starts.slice(0, 3)).toStrictEqual(['09:00', '09:30', '10:00']);
  });

  it('Scenario: summed buffers — Haircut 5 + Shave 10 (duration 45, buffer 15) end at 8:00 PM, not 8:15 PM', () => {
    const starts = clock(grid({ lengths: { travel: 0, duration: 45, buffer: 15 } }));
    expect(starts.at(-1)).toBe('20:00');
    expect(starts).not.toContain('20:15');
    expect(blockMinutes({ travel: 0, duration: 45, buffer: 15 })).toBe(60);
  });

  it('Scenario: home travel 30 — first 9:30 AM, last 8:00 PM, 43 starts; 2:00 PM blocks 1:30 – 3:00 PM', () => {
    const lengths: Lengths = { travel: 30, duration: 30, buffer: 0 };
    const starts = grid({ lengths });
    expect([clock(starts)[0], clock(starts).at(-1)]).toStrictEqual(['09:30', '20:00']);
    expect(starts).toHaveLength(43);
    expect(blockMinutes(lengths)).toBe(90);
    const times = startTimes(mmt('2026-10-06T14:00:00'), lengths);
    expect(clock([times.block_starts_at, times.ends_at, times.block_ends_at])).toStrictEqual([
      '13:30',
      '14:30',
      '15:00',
    ]);
  });

  it('Scenario: a shift that starts off the grid — 9:10 AM gives 9:15 AM', () => {
    expect(clock(grid({ free: [span('2026-10-06', '09:10', '21:00')] }))[0]).toBe('09:15');
  });

  it('Scenario: a 40-minute cell — the last start is 8:15 PM (ends 8:55 PM); 8:30 PM would end 9:10 PM', () => {
    const starts = clock(grid({ lengths: { travel: 0, duration: 40, buffer: 0 } }));
    expect(starts.at(-1)).toBe('20:15');
    expect(starts).toHaveLength(46);
  });

  it('Scenario: the same service twice — duration 60, last start 8:00 PM, 45 starts', () => {
    const starts = grid({ lengths: { travel: 0, duration: 60, buffer: 0 } });
    expect(clock(starts).at(-1)).toBe('20:00');
    expect(starts).toHaveLength(45);
  });

  it('a block must lie in one free interval — a lunch break: 9:00 – 1:00 PM and 2:00 – 9:00 PM give 42 starts', () => {
    const starts = grid({
      free: [span('2026-10-06', '09:00', '13:00'), span('2026-10-06', '14:00', '21:00')],
    });
    expect(starts).toHaveLength(42);
    expect(clock(starts)).toContain('12:30');
    expect(clock(starts)).not.toContain('12:45');
    expect(clock(starts)).not.toContain('13:45');
    expect(clock(starts)).toContain('14:00');
  });

  it('Scenario: merged touching shifts offer 12:45 PM, and the day has 47 starts as with one shift', () => {
    const shifts = [span('2026-10-07', '09:00', '13:00'), span('2026-10-07', '13:00', '21:00')];
    const starts = freeStarts({
      date: '2026-10-07',
      interval: 15,
      shifts,
      busy: [],
      lengths: HAIRCUT,
      now: NOW,
    });
    expect(clock(starts)).toContain('12:45');
    expect(starts).toHaveLength(47);
  });

  it('no free time gives no start; a start never lies on the next date', () => {
    expect(grid({ free: [] })).toStrictEqual([]);
    const overnight = { start: mmt('2026-10-06T22:00:00'), end: mmt('2026-10-07T02:00:00') };
    expect(clock(grid({ free: [overnight] })).at(-1)).toBe('23:45');
  });

  it('the grid counts from 00:00 MMT on a date whose offset differs from UTC midnight (5/10/30 minutes)', () => {
    for (const interval of [5, 10, 15, 30]) {
      const starts = grid({ interval });
      expect(
        starts.every((s) => (s - mmt('2026-10-06T00:00:00')) % (interval * 60_000) === 0),
      ).toBe(true);
    }
  });
});

describe('add-availability-lookup · freeStarts — shifts, busy blocks and the grid together', () => {
  const base = { date: '2026-10-06', interval: 15, lengths: HAIRCUT, now: NOW };

  it('Scenario: around a booking with a buffer — 2:00 – 2:35 PM removes 1:45, 2:00, 2:15 and 2:30; 1:30 and 2:45 stay (43 starts)', () => {
    const starts = clock(
      freeStarts({ ...base, shifts: [SHIFT], busy: [span('2026-10-06', '14:00', '14:35')] }),
    );
    expect(starts).toHaveLength(43);
    expect(starts).toContain('13:30');
    expect(starts).toContain('14:45');
    for (const gone of ['13:45', '14:00', '14:15', '14:30']) expect(starts).not.toContain(gone);
  });

  it('Scenario: a booking of another branch counts as it is — U Kyaw Zin: B3 from 1:00 PM, booking 2:00 – 2:30 PM → 28 starts', () => {
    const starts = clock(
      freeStarts({
        ...base,
        shifts: [span('2026-10-06', '13:00', '21:00')],
        busy: [span('2026-10-06', '14:00', '14:30')],
      }),
    );
    expect(starts).toHaveLength(28);
    for (const kept of ['13:30', '14:30']) expect(starts).toContain(kept);
    for (const gone of ['13:45', '14:00', '14:15']) expect(starts).not.toContain(gone);
  });

  it('Scenario: a home block 1:30 – 3:00 PM leaves 1:00 PM (touching) and 3:00 PM, nothing between', () => {
    const starts = clock(
      freeStarts({
        ...base,
        date: '2026-10-07',
        shifts: [span('2026-10-07', '09:00', '21:00')],
        busy: [span('2026-10-07', '13:30', '15:00')],
      }),
    );
    for (const kept of ['13:00', '15:00']) expect(starts).toContain(kept);
    for (const gone of ['13:15', '13:30', '14:00', '14:45']) expect(starts).not.toContain(gone);
  });

  it('Scenario: a morning leave (cut-off 1:00 PM) — the first start is 1:00 PM and 31 starts remain', () => {
    const starts = clock(
      freeStarts({ ...base, shifts: [SHIFT], busy: [span('2026-10-06', '00:00', '13:00')] }),
    );
    expect(starts[0]).toBe('13:00');
    expect(starts).toHaveLength(31);
  });

  it('Scenario: an afternoon leave — 9:00 AM … 12:30 PM (15 starts); 12:45 PM is not offered', () => {
    const starts = clock(
      freeStarts({ ...base, shifts: [SHIFT], busy: [span('2026-10-06', '13:00', '23:59')] }),
    );
    expect(starts).toHaveLength(15);
    expect(starts.at(-1)).toBe('12:30');
  });

  it('a busy interval at any hour without a shift offers nothing', () => {
    expect(freeStarts({ ...base, shifts: [], busy: [] })).toStrictEqual([]);
  });
});

describe('add-availability-lookup · visitBusy — the estimate of a visit in progress (P2-RULE-10 step 3 · D-VIS-13)', () => {
  const started = mmt('2026-10-05T10:05:00');

  it('Scenario: a Haircut from 10:05 AM (30 min) is busy until 10:35 AM', () => {
    expect(
      visitBusy({ started_at: started, planned_minutes: 30 }, mmt('2026-10-05T10:10:00'), 15),
    ).toStrictEqual({ start: started, end: mmt('2026-10-05T10:35:00') });
  });

  it('Scenario: no service line at 10:06 AM — busy until 10:21 AM (now + the 15-minute interval)', () => {
    expect(
      visitBusy({ started_at: started, planned_minutes: null }, mmt('2026-10-05T10:06:00'), 15),
    ).toStrictEqual({ start: started, end: mmt('2026-10-05T10:21:00') });
  });

  it('Scenario: a visit that runs late — at 10:40 AM it is busy until 10:40 AM, not longer', () => {
    expect(
      visitBusy({ started_at: started, planned_minutes: 30 }, mmt('2026-10-05T10:40:00'), 15),
    ).toStrictEqual({ start: started, end: mmt('2026-10-05T10:40:00') });
  });

  it('Scenario: Haircut + Shave from 10:20 AM (45 min with buffers) — busy until 11:05 AM', () => {
    const tenTwenty = mmt('2026-10-05T10:20:00');
    expect(
      visitBusy({ started_at: tenTwenty, planned_minutes: 45 }, mmt('2026-10-05T10:25:00'), 15).end,
    ).toBe(mmt('2026-10-05T11:05:00'));
  });

  it('Scenario: the first start after a walk-in haircut — 10:45 AM for Ko Aung, 10:15 AM for Ko Min (asked at 10:10 AM)', () => {
    const now = mmt('2026-10-05T10:10:00');
    const base = {
      date: '2026-10-05',
      interval: 15,
      shifts: [span('2026-10-05', '09:00', '21:00')],
      lengths: HAIRCUT,
      now,
    };
    const aung = freeStarts({
      ...base,
      busy: [visitBusy({ started_at: started, planned_minutes: 30 }, now, 15)],
    });
    expect(clock(aung)[0]).toBe('10:45');
    expect(clock(freeStarts({ ...base, busy: [] }))[0]).toBe('10:15');
  });

  it('Scenario: two visits at once — busy until 11:05 AM, the first start is 11:15 AM (asked at 10:25 AM)', () => {
    const now = mmt('2026-10-05T10:25:00');
    const starts = freeStarts({
      date: '2026-10-05',
      interval: 15,
      shifts: [span('2026-10-05', '09:00', '21:00')],
      lengths: HAIRCUT,
      now,
      busy: [
        visitBusy({ started_at: started, planned_minutes: 30 }, now, 15),
        visitBusy({ started_at: mmt('2026-10-05T10:20:00'), planned_minutes: 45 }, now, 15),
      ],
    });
    expect(clock(starts)[0]).toBe('11:15');
  });
});

describe('add-availability-lookup · unionStarts — any barber, each with their own length (D-BKG-05 · owner AV1)', () => {
  const KO_AUNG = '0199a3f2-0000-7000-8003-00000000e004';
  const KO_MIN = '0199a3f2-0000-7000-8003-00000000e005';
  const own = (lengths: Lengths) => grid({ lengths });

  it('Scenario: Ko Aung 40 minutes, Ko Min 30 — 8:30 PM lists Ko Min only, 8:15 PM lists both', () => {
    const union = unionStarts([
      { employee_id: KO_AUNG, starts: own({ travel: 0, duration: 40, buffer: 0 }) },
      { employee_id: KO_MIN, starts: own(HAIRCUT) },
    ]);
    const at = (time: string) => union.find((u) => clock([u.start])[0] === time)?.employee_ids;
    expect(at('20:30')).toStrictEqual([KO_MIN]);
    expect(at('20:15')).toStrictEqual([KO_AUNG, KO_MIN]);
    expect(union).toHaveLength(47);
  });

  it('starts are in time order, each candidate once per start, ids in the order the candidates came', () => {
    const union = unionStarts([
      { employee_id: KO_MIN, starts: [mmt('2026-10-06T09:15:00'), mmt('2026-10-06T09:00:00')] },
      { employee_id: KO_AUNG, starts: [mmt('2026-10-06T09:00:00'), mmt('2026-10-06T09:00:00')] },
    ]);
    expect(union).toStrictEqual([
      { start: mmt('2026-10-06T09:00:00'), employee_ids: [KO_MIN, KO_AUNG] },
      { start: mmt('2026-10-06T09:15:00'), employee_ids: [KO_MIN] },
    ]);
  });

  it('Scenario: one barber booked — 2:00 PM lists Ko Min only; 1:30 PM and 2:45 PM list both', () => {
    const aung = freeStarts({
      date: '2026-10-06',
      interval: 15,
      shifts: [SHIFT],
      busy: [span('2026-10-06', '14:00', '14:35')],
      lengths: HAIRCUT,
      now: NOW,
    });
    const union = unionStarts([
      { employee_id: KO_AUNG, starts: aung },
      { employee_id: KO_MIN, starts: grid() },
    ]);
    const ids = (time: string) => union.find((u) => clock([u.start])[0] === time)?.employee_ids;
    expect(ids('14:00')).toStrictEqual([KO_MIN]);
    expect(ids('13:30')).toStrictEqual([KO_AUNG, KO_MIN]);
    expect(ids('14:45')).toStrictEqual([KO_AUNG, KO_MIN]);
  });

  it('no candidate or no start gives an empty union', () => {
    expect(unionStarts([])).toStrictEqual([]);
    expect(unionStarts([{ employee_id: KO_AUNG, starts: [] }])).toStrictEqual([]);
  });

  it('the times of a start use the branch lengths for any barber and the barber’s own for one (AV1)', () => {
    const start = mmt('2026-10-06T20:15:00');
    const branch = startTimes(start, HAIRCUT);
    expect(clock([branch.ends_at, branch.block_ends_at])).toStrictEqual(['20:45', '20:45']);
    const aung = startTimes(start, { travel: 0, duration: 40, buffer: 0 });
    expect(clock([aung.ends_at, aung.block_ends_at])).toStrictEqual(['20:55', '20:55']);
    const buffered = startTimes(start, { travel: 0, duration: 30, buffer: 5 });
    expect(clock([buffered.ends_at, buffered.block_ends_at])).toStrictEqual(['20:45', '20:50']);
  });
});

describe('add-availability-lookup · day states and the next free time (P2.AVL.01 · proposal reading 7)', () => {
  const at = (date: string, time: string) => mmt(`${date}T${time}:00`);
  const days: DayStarts[] = [
    { date: '2026-10-05', closed: false, starts: [] },
    { date: '2026-10-06', closed: true, starts: [at('2026-10-06', '09:00')] },
    { date: '2026-10-07', closed: false, starts: [] },
    {
      date: '2026-10-08',
      closed: false,
      starts: [at('2026-10-08', '09:15'), at('2026-10-08', '09:30')],
    },
    { date: '2026-10-09', closed: false, starts: [at('2026-10-09', '09:00')] },
  ];

  it('closed for a closure, available with a start, full without one', () => {
    expect(days.map(dayState)).toStrictEqual(['full', 'closed', 'full', 'available', 'available']);
  });

  it('first_slot_at is the earliest start, and null for a full or a closed date', () => {
    expect(days.map(firstSlotAt)).toStrictEqual([
      null,
      null,
      null,
      at('2026-10-08', '09:15'),
      at('2026-10-09', '09:00'),
    ]);
  });

  it('Scenario: the strip asked from 05/Oct — the earliest start of any date, closed dates skipped', () => {
    expect(nextAvailableAt(days, '2026-10-05')).toBe(at('2026-10-08', '09:15'));
  });

  it('Scenario: the next free time lies after the requested dates — from 05/Oct with 05 – 07/Oct full gives 08/Oct', () => {
    expect(nextAvailableAt(days.slice(0, 3), '2026-10-05')).toBeNull();
    expect(nextAvailableAt(days, '2026-10-05')).toBe(at('2026-10-08', '09:15'));
  });

  it('a slot list with no start looks from the next date: 08/Oct empty → 09/Oct 9:00 AM', () => {
    expect(nextAvailableAt(days, '2026-10-09')).toBe(at('2026-10-09', '09:00'));
    expect(nextAvailableAt(days, '2026-10-10')).toBeNull();
  });

  it('Scenario: fully booked for the whole window — null', () => {
    expect(
      nextAvailableAt(
        [
          { date: '2026-10-05', closed: false, starts: [] },
          { date: '2026-10-06', closed: false, starts: [] },
        ],
        '2026-10-05',
      ),
    ).toBeNull();
  });

  it('dates given out of order still give the earliest start', () => {
    expect(nextAvailableAt([...days].reverse(), '2026-10-05')).toBe(at('2026-10-08', '09:15'));
  });
});
