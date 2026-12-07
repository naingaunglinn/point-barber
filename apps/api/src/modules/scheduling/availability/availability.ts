import { Injectable } from '@nestjs/common';
import {
  type BusinessDate,
  EmployeeStatus,
  ErrorCode,
  LocationType,
  businessDateOf,
  plusDays,
  todayMmt,
} from '@point/shared';

import { businessDaysBetween } from '../../../common/business-days.js';
import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { Eligibility, PriceQuote, type Quote, type QuoteSheet } from '../../catalog/index.js';
import { Assignments, PeopleDirectory } from '../../people/index.js';
import { BranchClosures, type ClosedDate, SettingsReader } from '../../platform/index.js';
import { AvailabilityBusyTime } from './availability-busy.js';
import type {
  AvailabilityDay,
  AvailabilityDays,
  AvailabilityQuery,
  AvailabilitySlots,
  NextAvailable,
  Unqualified,
} from './availability-types.js';
import {
  type DayStarts,
  type Lengths,
  blockMinutes,
  dayState,
  firstSlotAt,
  freeStarts,
  nextAvailableAt,
  startTimes,
  unionStarts,
} from './availability.rule.js';

// `Availability` — the one function that computes free start times (P2-RULE-10 · D-BKG-04 · design D3). The lookups
// P2.AVL.01 – 03 call it, and so will booking create and reschedule. It reads and takes no lock: `db` is the
// caller's transaction. The steps keep the order of the checks (proposal reading 14): items, window, closures,
// pricing per date, candidates.

/** What one date holds once the candidates, the quotes and the busy time are known. */
interface DayEval {
  readonly date: BusinessDate;
  readonly closure: ClosedDate | null;
  /** Assigned, eligible and asked — in picker order. */
  readonly candidates: readonly string[];
  /** The quote without a barber; null on a closed date. */
  readonly branch_quote: Quote | null;
  /** The candidates the quote prices for, in picker order, each with its own lengths and its starts. */
  readonly priced: readonly {
    readonly employee_id: string;
    readonly lengths: Lengths;
    readonly starts: readonly number[];
  }[];
  readonly unqualified?: Unqualified;
}

interface Ctx {
  readonly query: AvailabilityQuery;
  readonly now: Date;
  readonly today: BusinessDate;
  readonly last: BusinessDate;
  readonly interval: number;
  readonly cutoff: string;
  /** The booking's own travel, else the branch setting at HOME (design D3 step 1). */
  readonly travel: number;
  readonly sheet: QuoteSheet;
  /** The request position of each quoted item, in the order the sheet and its quotes hold them. */
  readonly quoted_at: readonly number[];
  /** The summed snapshot lengths of the fixed items (P3-RULE-06): added to every candidate and to the branch. */
  readonly fixed: { readonly duration: number; readonly buffer: number };
}

@Injectable()
export class Availability {
  constructor(
    private readonly clock: Clock,
    private readonly settings: SettingsReader,
    private readonly quotes: PriceQuote,
    private readonly eligibility: Eligibility,
    private readonly assignments: Assignments,
    private readonly directory: PeopleDirectory,
    private readonly closures: BranchClosures,
    private readonly busyTime: AvailabilityBusyTime,
  ) {}

  /** P2.AVL.01: one entry per date `from … to` (default: the window), the earliest start after them. */
  async dates(
    db: Tx,
    query: AvailabilityQuery & { readonly from?: BusinessDate; readonly to?: BusinessDate },
  ): Promise<AvailabilityDays> {
    const ctx = await this.prepare(db, query);
    const from = query.from ?? ctx.today;
    const to = query.to ?? ctx.last;
    if (from < ctx.today || to > ctx.last)
      throw new ProblemException(ErrorCode.OUTSIDE_WINDOW, 422);
    const evals = await this.evaluate(db, ctx, from);
    const requested = evals.filter((day) => day.date >= from && day.date <= to);
    this.assertPriced(ctx, requested);
    return {
      branch_id: query.branch_id,
      window: { from: ctx.today, to: ctx.last },
      no_eligible_employee: requested.every((day) => day.candidates.length === 0),
      days: requested.map((day) => this.dayOf(ctx, day)),
      next_available_at: this.nextAt(evals, from),
    };
  }

  /** P2.AVL.02: the starts of one date; 422 `date_closed` for a closure, `not_sold_here` when nobody is priced. */
  async slots(
    db: Tx,
    query: AvailabilityQuery & { readonly date: BusinessDate },
  ): Promise<AvailabilitySlots> {
    const ctx = await this.prepare(db, query);
    this.assertInWindow(ctx, query.date);
    const evals = await this.evaluate(db, ctx, query.date);
    const day = this.openDay(ctx, evals, query.date);
    const answer = this.dayOf(ctx, day);
    return {
      ...answer,
      no_eligible_employee: day.candidates.length === 0,
      next_available_at:
        answer.starts.length === 0 ? this.nextAt(evals, plusDays(query.date, 1)) : null,
    };
  }

  /**
   * The in-process check of booking create and reschedule (P3-RULE-04 step 6): true exactly when `slots` lists
   * `starts_at` for the one employee on its Myanmar date. Same 422s as `slots`; it loads the date only.
   */
  async offers(
    db: Tx,
    query: AvailabilityQuery & {
      readonly employee_ids: readonly [string];
      readonly starts_at: Date;
    },
  ): Promise<boolean> {
    const ctx = await this.prepare(db, query);
    const date = businessDateOf(query.starts_at);
    this.assertInWindow(ctx, date);
    const evals = await this.evaluate(db, ctx, date, date);
    const day = this.openDay(ctx, evals, date);
    const [employee] = query.employee_ids;
    const at = query.starts_at.getTime();
    return this.dayOf(ctx, day).starts.some(
      (start) => start.starts_at.getTime() === at && start.employee_ids.includes(employee),
    );
  }

  /** P2.AVL.03: each barber's earliest start from now to the window's last date, closed dates skipped. */
  async next(db: Tx, query: AvailabilityQuery): Promise<NextAvailable[]> {
    const ctx = await this.prepare(db, query);
    const evals = await this.evaluate(db, ctx, ctx.today);
    const earliest = new Map<string, number>();
    const candidates = new Set<string>();
    for (const day of evals) {
      for (const id of day.candidates) candidates.add(id);
      if (day.closure !== null) continue;
      for (const priced of day.priced) {
        const first = priced.starts[0];
        const known = earliest.get(priced.employee_id);
        if (first !== undefined && (known === undefined || first < known)) {
          earliest.set(priced.employee_id, first);
        }
      }
    }
    const ids = query.employee_ids ?? (await this.directory.pickerOrder(db, [...candidates]));
    return ids.map((employee_id) => {
      const at = earliest.get(employee_id);
      return { employee_id, next_available_at: at === undefined ? null : new Date(at) };
    });
  }

  private assertInWindow(ctx: Ctx, date: BusinessDate): void {
    if (date < ctx.today || date > ctx.last)
      throw new ProblemException(ErrorCode.OUTSIDE_WINDOW, 422);
  }

  /** The day of `date` for a slot list or an offer: the window, the closure and the pricing answer here, in that order. */
  private openDay(ctx: Ctx, evals: readonly DayEval[], date: BusinessDate): DayEval {
    const day = evals.find((candidate) => candidate.date === date);
    if (day === undefined) throw new Error('Availability: the date is missing from its own range');
    if (day.closure !== null) throw new ProblemException(ErrorCode.DATE_CLOSED, 422);
    this.assertPriced(ctx, [day]);
    return day;
  }

  /** Steps 1 – 2: the clock, the settings and the item checks (a refusal answers 422 before anything else). */
  private async prepare(db: Tx, query: AvailabilityQuery): Promise<Ctx> {
    // An unknown branch id is 404 `not_found` for every caller — the body of a branch out of the read scope.
    if (!(await this.directory.branchExists(db, query.branch_id))) {
      throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    }
    const now = this.clock.now();
    const today = todayMmt(now);
    const settings = await this.settings.effective(
      [
        'booking.slot_interval_minutes',
        'booking.advance_window_days',
        'home_service.travel_minutes',
        'home_service.transport_fee_amount',
        'leave.half_day_cutoff_time',
      ],
      query.branch_id,
    );
    // A fixed item skips the checks and the quote (P3-RULE-06); the refusals name the request's positions.
    const quoted = query.items.flatMap((item, index) => ('fixed' in item ? [] : [{ item, index }]));
    const sheet = await this.quotes.sheet(db, {
      branch_id: query.branch_id,
      location_type: query.location_type,
      items: quoted.map((entry) => entry.item),
      settings,
    });
    const quotedAt = quoted.map((entry) => entry.index);
    const [first] = sheet.refusals;
    if (first !== undefined) {
      throw new ProblemException(first.code, 422, {
        errors: sheet.refusals.map((refusal) => ({
          field: `item[${quotedAt[refusal.index] ?? refusal.index}]`,
          code: refusal.code,
        })),
      });
    }
    return {
      query,
      now,
      today,
      last: plusDays(today, settings['booking.advance_window_days']),
      interval: settings['booking.slot_interval_minutes'],
      cutoff: settings['leave.half_day_cutoff_time'],
      travel:
        query.travel_minutes ??
        (query.location_type === LocationType.HOME ? settings['home_service.travel_minutes'] : 0),
      sheet,
      quoted_at: quotedAt,
      fixed: query.items.reduce(
        (sum, item) =>
          'fixed' in item
            ? {
                duration: sum.duration + item.fixed.duration_minutes,
                buffer: sum.buffer + item.fixed.buffer_minutes,
              }
            : sum,
        { duration: 0, buffer: 0 },
      ),
    };
  }

  /**
   * Steps 4 – 8 for every date `from … last`: the closures, the candidates, the quotes of every (date,
   * candidate) and (date, no barber) pair, the busy time and the rule. The dates after the ones asked for are
   * loaded too, only to find the next free start (design D4 "the loaded range").
   */
  private async evaluate(
    db: Tx,
    ctx: Ctx,
    from: BusinessDate,
    to: BusinessDate = ctx.last,
  ): Promise<DayEval[]> {
    const { query } = ctx;
    const asked = query.employee_ids ?? undefined;
    const dates = businessDaysBetween(from, to);
    const range = { branch_id: query.branch_id, from, to };
    const narrowed = asked === undefined ? {} : { employee_ids: asked };
    const closed = new Map(
      (await this.closures.onDates({ branch_ids: [query.branch_id], from, to }, db)).map(
        (closure) => [closure.date, closure],
      ),
    );
    const assigned = await this.assignments.activeAssignedByDate(db, { ...range, ...narrowed });
    const eligible = await this.eligibility.eligibleByDate(db, {
      ...range,
      ...narrowed,
      service_ids: [...new Set(query.items.map((item) => item.service_id))],
      home: query.location_type === LocationType.HOME,
    });
    const candidatesOf = (date: BusinessDate): string[] => {
      const allowed = new Set(eligible.get(date)?.eligible ?? []);
      return (assigned.get(date) ?? []).filter((id) => allowed.has(id));
    };
    const everyone = [...new Set(dates.flatMap(candidatesOf))];
    const order = await this.directory.pickerOrder(db, everyone);
    const rank = new Map(order.map((id, index) => [id, index]));
    const inOrder = (ids: readonly string[]): string[] =>
      [...ids].sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));

    const open = dates.filter((date) => !closed.has(date));
    const pairs = open.flatMap((date) => [
      { date, employee_id: null },
      ...candidatesOf(date).map((employee_id) => ({ date, employee_id })),
    ]);
    const quoted = new Map(
      ctx.sheet.quote(pairs).map((quote) => [`${quote.date}|${quote.employee_id ?? ''}`, quote]),
    );
    const time = await this.busyTime.load(db, {
      employee_ids: order,
      branch_id: query.branch_id,
      from,
      to,
      now: ctx.now,
      today: ctx.today,
      interval: ctx.interval,
      cutoff: ctx.cutoff,
      exclude_booking_id: query.exclude_booking_id ?? null,
    });
    // The status of the one asked-for employee, read at most once and only when it is needed.
    let status: Promise<number | null> | undefined;
    const statusOf = (id: string): Promise<number | null> =>
      (status ??= this.directory.statusOf(db, id));

    const days: DayEval[] = [];
    for (const date of dates) {
      const closure = closed.get(date) ?? null;
      const candidates = inOrder(candidatesOf(date));
      const priced =
        closure !== null
          ? []
          : candidates.flatMap((employee_id) => {
              const quote = quoted.get(`${date}|${employee_id}`);
              if (quote === undefined || !quote.complete) return [];
              const lengths = lengthsOf(quote, ctx);
              return [
                {
                  employee_id,
                  lengths,
                  starts: freeStarts({
                    date,
                    interval: ctx.interval,
                    now: ctx.now.getTime(),
                    lengths,
                    shifts: time.get(employee_id)?.shifts.get(date) ?? [],
                    busy: time.get(employee_id)?.busy ?? [],
                  }),
                },
              ];
            });
      const [only] = asked ?? [];
      const unqualified =
        closure === null && asked?.length === 1 && only !== undefined && !candidates.includes(only)
          ? await this.why(
              only,
              date,
              assigned.get(date) ?? [],
              eligible.get(date),
              query,
              statusOf,
            )
          : undefined;
      days.push({
        date,
        closure,
        candidates,
        branch_quote: quoted.get(`${date}|`) ?? null,
        priced,
        ...(unqualified === undefined ? {} : { unqualified }),
      });
    }
    return days;
  }

  /** Step 9, `unqualified`: the first reason the one asked-for employee is not a candidate on a date. */
  private async why(
    employee: string,
    date: BusinessDate,
    assigned: readonly string[],
    eligible: { readonly services: ReadonlyMap<string, ReadonlySet<string>> } | undefined,
    query: AvailabilityQuery,
    statusOf: (id: string) => Promise<number | null>,
  ): Promise<Unqualified> {
    if (!assigned.includes(employee)) {
      const status = await statusOf(employee);
      return {
        employee_id: employee,
        reason:
          status !== null && status !== EmployeeStatus.ACTIVE
            ? 'inactive'
            : 'not_assigned_to_branch',
      };
    }
    const held = eligible?.services.get(employee);
    return {
      employee_id: employee,
      reason: 'not_eligible',
      item_indexes: query.items.flatMap((item, index) =>
        held?.has(item.service_id) === true ? [] : [index],
      ),
    };
  }

  /**
   * AV2: a request no date of which can be sold answers 422 `not_sold_here`, naming the items the quote
   * without a barber does not sell. A date is unsold when no candidate is priced and the quote without a
   * barber is incomplete; a closed date never is (the check runs after the closure check — proposal reading 14).
   */
  private assertPriced(ctx: Ctx, requested: readonly DayEval[]): void {
    const unsold = (day: DayEval): boolean =>
      day.closure === null && day.priced.length === 0 && day.branch_quote?.complete !== true;
    const [first] = requested;
    if (first === undefined || !requested.every(unsold)) return;
    throw new ProblemException(ErrorCode.NOT_SOLD_HERE, 422, {
      errors: (first.branch_quote?.items ?? []).flatMap((item, index) =>
        item.sold
          ? []
          : [{ field: `item[${ctx.quoted_at[index] ?? index}]`, code: ErrorCode.NOT_SOLD_HERE }],
      ),
    });
  }

  /** The lengths of the response for a date: the one barber's own, else the branch's (owner AV1 · reading 12). */
  private lengthsFor(ctx: Ctx, day: DayEval): Lengths {
    const [only] = ctx.query.employee_ids ?? [];
    const own =
      ctx.query.employee_ids?.length === 1
        ? day.priced.find((priced) => priced.employee_id === only)
        : undefined;
    if (own !== undefined) return own.lengths;
    const items = day.branch_quote?.items ?? [];
    return ctx.sheet.branch_lengths.reduce<Lengths>(
      (sum, fallback, index) => {
        const item = items[index];
        const sold = item?.sold === true;
        return {
          travel: sum.travel,
          duration:
            sum.duration +
            (sold ? (item.duration_minutes ?? 0) : (fallback?.duration_minutes ?? 0)),
          buffer:
            sum.buffer + (sold ? (item.buffer_minutes ?? 0) : (fallback?.buffer_minutes ?? 0)),
        };
      },
      { travel: ctx.travel, duration: ctx.fixed.duration, buffer: ctx.fixed.buffer },
    );
  }

  private dayOf(ctx: Ctx, day: DayEval): AvailabilityDay {
    const lengths = this.lengthsFor(ctx, day);
    const unioned = unionStarts(
      day.priced.map((priced) => ({ employee_id: priced.employee_id, starts: priced.starts })),
    );
    const starts = unioned.map((union) => {
      const times = startTimes(union.start, lengths);
      return {
        starts_at: new Date(times.starts_at),
        ends_at: new Date(times.ends_at),
        block_starts_at: new Date(times.block_starts_at),
        block_ends_at: new Date(times.block_ends_at),
        employee_ids: union.employee_ids,
      };
    });
    const offered = dayStarts(
      day,
      unioned.map((union) => union.start),
    );
    const first = firstSlotAt(offered);
    return {
      date: day.date,
      state: dayState(offered),
      closure:
        day.closure === null
          ? null
          : { notice_mm: day.closure.notice_mm, notice_en: day.closure.notice_en },
      interval: ctx.interval,
      duration_minutes: lengths.duration,
      block_minutes: blockMinutes(lengths),
      starts,
      first_slot_at: first === null ? null : new Date(first),
      ...(day.unqualified === undefined ? {} : { unqualified: day.unqualified }),
    };
  }

  /** The earliest offered start on a date from `from` on, closed dates skipped (reading 7). */
  private nextAt(evals: readonly DayEval[], from: BusinessDate): Date | null {
    const at = nextAvailableAt(
      evals.map((day) =>
        dayStarts(
          day,
          unionStarts(day.priced).map((union) => union.start),
        ),
      ),
      from,
    );
    return at === null ? null : new Date(at);
  }
}

function dayStarts(day: DayEval, starts: readonly number[]): DayStarts {
  return { date: day.date, closed: day.closure !== null, starts };
}

/** The lengths of a complete quote: its durations and buffers plus the fixed items', and the request's travel. */
function lengthsOf(quote: Quote, ctx: Ctx): Lengths {
  return {
    travel: ctx.travel,
    duration: quote.duration_minutes + ctx.fixed.duration,
    buffer: quote.items.reduce((sum, item) => sum + (item.buffer_minutes ?? 0), ctx.fixed.buffer),
  };
}
