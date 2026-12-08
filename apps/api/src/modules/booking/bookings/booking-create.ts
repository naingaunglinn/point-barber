import { Injectable } from '@nestjs/common';
import {
  type BookingCreate as BookingCreateBody,
  type BookingDto,
  BookingChannel,
  BookingStatus,
  ErrorCode,
  LocationType,
  businessDateOf,
  moneyFromWire,
  moneyToWire,
  normalizePhone,
  plusDays,
  todayMmt,
  toDate,
  toMmtIso,
  WarningCode,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { isBookingOverlap } from '../../../common/database/errors.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { toQuoteDto } from '../../catalog/index.js';
import { PeopleDirectory } from '../../people/index.js';
import { Audit, BranchClosures, SettingsReader } from '../../platform/index.js';
import { Availability, type AvailabilityDay } from '../../scheduling/index.js';
import { Customers } from '../customers/customers.js';
import { CustomerBookingsRepository } from '../repositories/customer-bookings.repository.js';
import { BookingsRepository, type TokenBooking } from '../repositories/bookings.repository.js';
import { BookingBlock } from './booking-block.js';
import { BOOKING_CREATED, bookingEvent } from './booking-events.js';
import { type BookingSnapshot, BookingPricing } from './booking-pricing.js';
import { BookingTokenLock } from './booking-token-lock.js';
import { BookingView } from './booking-view.js';
import { ManageToken } from './manage-token.js';
import { NextFree } from './next-free.js';

// The staff create pipeline (add-staff-booking design D4 · P3-RULE-04 steps 1, 3 – 6, 8 – 9 · API-IDEM-02 / 03 / 06 ·
// D-BKG-08): one `TransactionRunner.run` (READ COMMITTED) in which the text order is the lock order — token lock →
// customer row → bookings insert. The public booking (#63) will extend it with its own steps 2 and 7.

export const BOOKING_CREATE = 'booking.create';

/** The answer of a create: the booking, whether it is a replay, the warnings, and the link built from the token. */
export interface BookingCreated {
  readonly booking: BookingDto;
  readonly replayed: boolean;
  readonly warnings: readonly { code: string; params?: Record<string, unknown> }[];
  readonly manage_url: string;
}

/** What identifies a booking for a repeated manage token; the branch by id (staff) or by code (website). */
export interface ReplayKey {
  readonly manage_token: string;
  readonly branch: { readonly id: string } | { readonly code: string };
  readonly booked_employee_id: string;
  readonly starts_at: string;
  readonly phone: string;
}

/**
 * What a caller adds to the pipeline (add-public-booking-modal design D1 · D6): `channel` ONLINE stores the booking with
 * no creator, writes the customer and the audit row with no actor and skips the staff-only warning (step 11);
 * `beforeInsert` runs after the slot (step 9) and before the insert (step 10) on the locked customer — a refusal rolls
 * the transaction back. Staff pass nothing.
 */
export interface CreateContext {
  readonly channel?: BookingChannel;
  readonly beforeInsert?: (tx: Tx, locked: { readonly customer_id: string }) => Promise<void>;
}

@Injectable()
export class BookingCreate {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
    private readonly settings: SettingsReader,
    private readonly closures: BranchClosures,
    private readonly availability: Availability,
    private readonly pricing: BookingPricing,
    private readonly customers: Customers,
    private readonly bookings: BookingsRepository,
    private readonly customerBookings: CustomerBookingsRepository,
    private readonly view: BookingView,
    private readonly token: ManageToken,
    private readonly tokenLock: BookingTokenLock,
    private readonly directory: PeopleDirectory,
    private readonly audit: Audit,
    private readonly events: DomainEvents,
  ) {}

  /** P3.BKG.04 (steps 1 – 12). A lost race on the DB exclusion answers 409 `slot_taken` from a fresh read. */
  async create(body: BookingCreateBody, ctx: CreateContext = {}): Promise<BookingCreated> {
    try {
      return await this.runner.run((tx) => this.run(tx, body, ctx));
    } catch (error) {
      if (!isBookingOverlap(error)) throw error;
      throw await this.slotTaken(body);
    }
  }

  private async run(tx: Tx, body: BookingCreateBody, ctx: CreateContext): Promise<BookingCreated> {
    const channel = ctx.channel ?? BookingChannel.STAFF;
    const online = channel === BookingChannel.ONLINE;
    const caller = RequestContext.current()?.user_id;
    if (caller === undefined && !online) throw new Error('BookingCreate: no signed-in caller');
    // An online booking has no creator (`bookings_channel_user_c`): the customer row and the audit row have no actor.
    const actorUserId = online ? null : (caller ?? null);
    const hash = this.token.hash(body.manage_token);
    const manageUrl = this.token.url(body.manage_token);

    // Step 1: a lock-free look, then the blocking token lock and a second look — a replay or a mismatch writes nothing.
    const key = {
      manage_token: body.manage_token,
      branch: { id: body.branch_id },
      booked_employee_id: body.booked_employee_id,
      starts_at: body.starts_at,
      phone: body.phone,
    };
    let known = await this.lookupReplay(tx, key);
    if (known === null) {
      await this.tokenLock.acquire(tx, hash);
      known = await this.lookupReplay(tx, key);
    }
    if (known !== null) return this.replay(tx, known, manageUrl);

    const startsAt = toDate(body.starts_at);
    const businessDate = businessDateOf(startsAt);
    const location = body.location_type;
    const items = body.items.map((item) => ({
      service_id: item.service_id,
      service_variant_id: item.service_variant_id ?? null,
    }));

    // Step 2: items — the quote of the booked barber on the booking's date.
    const quote = await this.pricing.quote(tx, {
      branch_id: body.branch_id,
      location_type: location,
      date: businessDate,
      employee_id: body.booked_employee_id,
      items,
    });
    const refused = this.pricing.refusals(quote);
    const [first] = refused;
    if (first !== undefined) {
      throw new ProblemException(first.code, 422, {
        errors: refused.map((item) => ({ field: item.field, code: item.code })),
      });
    }

    // Step 3: a home booking needs an address.
    const address = body.home_address ?? null;
    if (location === LocationType.HOME && (address === null || address.trim() === '')) {
      throw new ProblemException(ErrorCode.HOME_ADDRESS_REQUIRED, 422, {
        errors: [{ field: 'home_address', code: ErrorCode.HOME_ADDRESS_REQUIRED }],
      });
    }

    // Step 4: the advance window, by the Myanmar calendar date (D-PLT-15).
    const settings = await this.settings.effective(
      ['booking.advance_window_days', 'home_service.travel_minutes'],
      body.branch_id,
    );
    const today = todayMmt(this.clock.now());
    if (
      businessDate < today ||
      businessDate > plusDays(today, settings['booking.advance_window_days'])
    ) {
      throw new ProblemException(ErrorCode.OUTSIDE_WINDOW, 422);
    }

    // Step 5: no booking on a closure.
    const closed = await this.closures.onDates(
      { branch_ids: [body.branch_id], from: businessDate, to: businessDate },
      tx,
    );
    if (closed.length > 0) throw new ProblemException(ErrorCode.DATE_CLOSED, 422);

    // Step 6: the barber — the one availability call; its `unqualified` answer is the barber check.
    const day = await this.availability.slots(tx, {
      branch_id: body.branch_id,
      location_type: location,
      items,
      employee_ids: [body.booked_employee_id],
      date: businessDate,
    });
    this.assertQualified(day);

    // Step 7: the customer — found or created by phone, the row stays locked until commit.
    const matched = await this.customers.matchOrCreate(tx, {
      phone: body.phone,
      name: body.customer_name,
      actor_user_id: actorUserId,
    });

    // Step 8: price — the snapshot of step 2's quote, and the total the drawer showed.
    const snapshot = this.pricing.snapshot(quote);
    if (
      body.expected_total_amount !== undefined &&
      body.expected_total_amount !== null &&
      moneyFromWire(body.expected_total_amount) !== snapshot.total
    ) {
      throw new ProblemException(ErrorCode.PRICE_CHANGED, 409, {
        // The website's 409 names the total the visitor must see (spec "The price changed meanwhile": `context.quote.total_amount`).
        context: {
          quote: online
            ? { ...toQuoteDto(quote), total_amount: moneyToWire(snapshot.total) }
            : toQuoteDto(quote),
        },
      });
    }

    // Step 9: the slot — one of the starts of step 6's day.
    const offered = day.starts.map((start) => toMmtIso(start.starts_at));
    if (!offered.includes(toMmtIso(startsAt))) {
      throw slotTakenProblem(NextFree.nearest(offered, toMmtIso(startsAt), 3));
    }

    if (ctx.beforeInsert !== undefined) {
      await ctx.beforeInsert(tx, { customer_id: matched.customer.id });
    }

    // Step 10: insert; the DB exclusion `bookings_no_overlap` is the last line (D-BKG-08).
    const travel = location === LocationType.HOME ? settings['home_service.travel_minutes'] : 0;
    const times = BookingBlock.compute({
      starts_at: startsAt,
      items: snapshot.items,
      travel_minutes: travel,
    });
    const id = uuidV7(this.clock.now().getTime());
    await this.bookings.insert(tx, {
      id,
      branch_id: body.branch_id,
      customer_id: matched.customer.id,
      customer_name: body.customer_name,
      booked_employee_id: body.booked_employee_id,
      location_type: location,
      home_address: location === LocationType.HOME ? address : null,
      home_address_note: location === LocationType.HOME ? (body.home_address_note ?? null) : null,
      transport_fee_amount: snapshot.transport_fee,
      channel,
      created_by_user_id: actorUserId,
      starts_at: times.starts_at,
      ends_at: times.ends_at,
      block_starts_at: times.block_starts_at,
      block_ends_at: times.block_ends_at,
      business_date: times.business_date,
      status: BookingStatus.BOOKED,
      manage_token_hash: hash,
      items: snapshot.items.map((item, index) => ({
        id: uuidV7(this.clock.now().getTime()),
        sort_order: index + 1,
        service_id: item.service_id,
        service_variant_id: item.service_variant_id,
        unit_price_amount: item.unit_price,
        duration_minutes: item.duration_minutes,
        buffer_minutes: item.buffer_minutes,
      })),
    });

    // Step 11 (staff only): the earliest other upcoming booking of the customer in the caller's read scope (AD-BKG-06).
    const scope = RequestContext.current()?.grants?.readScope;
    const upcoming = online
      ? []
      : await this.customerBookings.upcoming(
          tx,
          matched.customer.id,
          scope === undefined ? [] : toReadScope(scope),
          this.clock.now(),
        );
    const [next] = upcoming.filter((booking) => booking.id !== id);
    const warnings: BookingCreated['warnings'] = online
      ? []
      : [
          ...matched.warnings,
          ...(next === undefined
            ? []
            : [
                {
                  code: WarningCode.CUSTOMER_HAS_UPCOMING_BOOKING,
                  params: { starts_at: toMmtIso(next.starts_at) },
                },
              ]),
        ];

    // Step 12: the event (after commit) and the audit row; neither carries the token or a name.
    await this.announce(tx, id, body, times, snapshot, matched.customer.id, actorUserId, channel);
    return {
      booking: await this.view.toDto(tx, id),
      replayed: false,
      warnings,
      manage_url: manageUrl,
    };
  }

  /**
   * The lock-free look of step 1 (add-staff-booking D4 · API-IDEM-03; exported for the website create, add-public-booking-modal
   * design D6 step 2, which runs it before any limit): the stored booking of a repeated token, `null` for a new one;
   * a token with other identifying fields is 422 `idempotency_mismatch`. It writes and counts nothing.
   */
  async lookupReplay(db: Tx, key: ReplayKey): Promise<TokenBooking | null> {
    const known = await this.bookings.findByTokenHash(db, this.token.hash(key.manage_token));
    if (known === null) return null;
    const branchOk =
      'id' in key.branch
        ? known.branch_id === key.branch.id
        : known.branches.code.toUpperCase() === key.branch.code.toUpperCase();
    const same =
      branchOk &&
      known.booked_employee_id === key.booked_employee_id &&
      known.starts_at.getTime() === toDate(key.starts_at).getTime() &&
      normalizePhone(key.phone) === known.customers.phone_normalized;
    if (!same) throw new ProblemException(ErrorCode.IDEMPOTENCY_MISMATCH, 422);
    return known;
  }

  /** A repeated token: the same booking answers 200 with the stored booking (API-IDEM-03). */
  private async replay(tx: Tx, known: TokenBooking, manageUrl: string): Promise<BookingCreated> {
    this.audit.skip();
    const context = RequestContext.current();
    if (context !== undefined) context.idempotent_replayed = true;
    return {
      booking: await this.view.toDto(tx, known.id),
      replayed: true,
      warnings: [],
      manage_url: manageUrl,
    };
  }

  /** The barber check of P3-RULE-04 #3 from the availability function's `unqualified` answer (proposal reading 9). */
  private assertQualified(day: AvailabilityDay): void {
    const { unqualified } = day;
    if (unqualified === undefined) return;
    if (unqualified.reason !== 'not_eligible') {
      throw new ProblemException(ErrorCode.NOT_ASSIGNED_TO_BRANCH, 422);
    }
    throw new ProblemException(ErrorCode.NOT_ELIGIBLE, 422, {
      errors: (unqualified.item_indexes ?? []).map((index) => ({
        field: `items[${index}].service_id`,
        code: ErrorCode.NOT_ELIGIBLE,
      })),
    });
  }

  private async announce(
    tx: Tx,
    id: string,
    body: BookingCreateBody,
    times: ReturnType<typeof BookingBlock.compute>,
    snapshot: BookingSnapshot,
    customerId: string,
    actorUserId: string | null,
    channel: BookingChannel,
  ): Promise<void> {
    const barberUserId = await this.directory.userIdOfEmployee(tx, body.booked_employee_id);
    this.events.collect(
      bookingEvent(
        BOOKING_CREATED,
        {
          id,
          branch_id: body.branch_id,
          booked_employee_id: body.booked_employee_id,
          starts_at: times.starts_at,
          ends_at: times.ends_at,
          status: BookingStatus.BOOKED,
          channel,
          location_type: body.location_type,
        },
        actorUserId,
        barberUserId,
      ),
    );
    await this.audit.emit({
      action: BOOKING_CREATE,
      entity_type: 'bookings',
      entity_id: id,
      branch_id: body.branch_id,
      // The booking's identifying fields, its items with their snapshots, the location and the totals (D-BKG-11 · API-AUD-01):
      // never the manage token or its hash.
      after: {
        branch_id: body.branch_id,
        customer_id: customerId,
        booked_employee_id: body.booked_employee_id,
        location_type: body.location_type,
        business_date: times.business_date,
        starts_at: toMmtIso(times.starts_at),
        ends_at: toMmtIso(times.ends_at),
        status: BookingStatus.BOOKED,
        channel,
        items: snapshot.items.map((item, index) => ({
          sort_order: index + 1,
          service_id: item.service_id,
          service_variant_id: item.service_variant_id,
          unit_price_amount: moneyToWire(item.unit_price),
          duration_minutes: item.duration_minutes,
          buffer_minutes: item.buffer_minutes,
        })),
        transport_fee_amount:
          snapshot.transport_fee === null ? null : moneyToWire(snapshot.transport_fee),
        subtotal_amount: moneyToWire(snapshot.subtotal),
        total_amount: moneyToWire(snapshot.total),
      },
    });
  }

  /** The lost race: the transaction is gone, so the free starts are read again (no transaction) after the first commit. */
  private async slotTaken(body: BookingCreateBody): Promise<ProblemException> {
    const day = await this.runner.snapshot((db) =>
      this.availability.slots(db, {
        branch_id: body.branch_id,
        location_type: body.location_type,
        items: body.items.map((item) => ({
          service_id: item.service_id,
          service_variant_id: item.service_variant_id ?? null,
        })),
        employee_ids: [body.booked_employee_id],
        date: businessDateOf(body.starts_at),
      }),
    );
    return slotTakenProblem(
      NextFree.nearest(
        day.starts.map((start) => toMmtIso(start.starts_at)),
        toMmtIso(toDate(body.starts_at)),
        3,
      ),
    );
  }
}

/** 409 `slot_taken` with `errors[0].params.next_free` (SB2 ★ · AD-CAL-05). */
export function slotTakenProblem(nextFree: readonly string[]): ProblemException {
  return new ProblemException(ErrorCode.SLOT_TAKEN, 409, {
    errors: [
      {
        field: 'starts_at',
        code: ErrorCode.SLOT_TAKEN,
        params: { next_free: [...nextFree] },
      },
    ],
  });
}
