import { type LocationType, toMmtIso } from '@point/shared';

import { TransactionRunner } from '../../src/common/database/transaction-runner.js';
import { ProblemException } from '../../src/common/http/problem.exception.js';
import {
  type AvailabilityDay,
  type AvailabilityQuery,
  Availability,
} from '../../src/modules/scheduling/index.js';
import { B3, HAIRCUT } from '../builders/availability.js';
import type { SeededApp } from './seeded.js';

// add-availability-lookup — how the scenarios call `Availability`: inside the runner's transaction, as the
// booking callers do, with the request of the scenario's first sentence.

type Ask = Partial<AvailabilityQuery>;

export const request = (ask: Ask = {}): AvailabilityQuery => ({
  branch_id: B3,
  location_type: 1 satisfies LocationType,
  items: [{ service_id: HAIRCUT }],
  ...ask,
});

export function asker(s: SeededApp) {
  const runner = s.app.get(TransactionRunner);
  const availability = s.app.get(Availability);
  return {
    dates: (ask: Ask & { from?: string; to?: string } = {}) => {
      const { from, to, ...rest } = ask;
      return runner.run((tx) =>
        availability.dates(tx, {
          ...request(rest),
          ...(from === undefined ? {} : { from }),
          ...(to === undefined ? {} : { to }),
        }),
      );
    },
    slots: (date: string, ask: Ask = {}) =>
      runner.run((tx) => availability.slots(tx, { ...request(ask), date })),
    next: (ask: Ask = {}) => runner.run((tx) => availability.next(tx, request(ask))),
    offers: (employee: string, startsAt: Date, ask: Ask = {}) =>
      runner.run((tx) =>
        availability.offers(tx, {
          ...request(ask),
          employee_ids: [employee],
          starts_at: startsAt,
        }),
      ),
  };
}

/** The 422 / 404 the call raised: status, code and the field errors. */
export async function problemOf(work: Promise<unknown>): Promise<{
  readonly status: number;
  readonly code: string;
  readonly errors: readonly { readonly field: string; readonly code: string }[];
}> {
  try {
    await work;
  } catch (error) {
    if (error instanceof ProblemException) {
      return {
        status: error.status,
        code: error.code,
        errors: error.options.errors ?? [],
      };
    }
    throw error;
  }
  throw new Error('the call did not raise a problem');
}

/** `HH:MM` Myanmar Time of an instant. */
export const hhmm = (at: Date): string => toMmtIso(at).slice(11, 16);

/** The starts of a day as `HH:MM`. */
export const startTimes = (day: AvailabilityDay): string[] =>
  day.starts.map((start) => hhmm(start.starts_at));

/** The ISO text with `+06:30` of an instant, or null. */
export const iso = (at: Date | null): string | null => (at === null ? null : toMmtIso(at));
