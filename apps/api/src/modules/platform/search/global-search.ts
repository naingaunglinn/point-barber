import { Injectable } from '@nestjs/common';
import {
  type GlobalSearchQuery,
  type GlobalSearchResult,
  businessDateOf,
  parseCustomerQuery,
} from '@point/shared';

import type { GrantSet } from '../../../common/access/grant-set.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { type BookingReach, SearchPorts } from './search-ports.js';

// P1.SYS.04 (add-global-search design D1): which groups the caller's codes open, and what each is asked
// for. A group whose code is missing is `[]` without a query, and nothing is decided by a role's name
// (D-SRC-01 · AD-NAV-01).

/** The caller as the search sees them: the grants the access guard built, and their employee. */
export interface SearchCaller {
  readonly grants: GrantSet;
  readonly employeeId: string | undefined;
}

@Injectable()
export class GlobalSearch {
  constructor(
    private readonly ports: SearchPorts,
    private readonly clock: Clock,
  ) {}

  async run(db: Tx, caller: SearchCaller, query: GlobalSearchQuery): Promise<GlobalSearchResult> {
    const { grants } = caller;
    const parsed = parseCustomerQuery(query.q);
    const none: GlobalSearchResult = { customers: [], bookings: [], sales: [], employees: [] };
    if (parsed === null) return none;
    const reach = this.bookingReach(caller);
    const today = businessDateOf(this.clock.now());
    const [customers, bookings, sales, employees] = await Promise.all([
      grants.anyOf('customer')
        ? this.ports.customers.find(db, parsed, toReadScope(grants.readScope), query.limit)
        : [],
      reach === null ? [] : this.ports.bookings.find(db, parsed, reach, today, query.limit),
      // `sale.view` itself, not any `sale.*` code: the Barber seed holds sale.create and sale.late_entry
      // and no sale.view (owner GS-D = A).
      grants.has('sale.view')
        ? this.ports.sales.find(db, query.q, toReadScope(grants.branches('sale.view')), query.limit)
        : [],
      // Any `employee.*` code, at the branches of the employee codes (owner GS-A = A): what the Employees
      // screen would show the caller for the same text.
      grants.anyOf('employee')
        ? this.ports.employees.find(
            db,
            query.q,
            toReadScope(grants.branchesOfModule('employee')),
            query.limit,
          )
        : [],
    ]);
    return { ...none, customers, bookings, sales, employees };
  }

  /** A booking code → the branches the codes cover; none → the caller's own bookings (P3-RULE-11). */
  private bookingReach({ grants, employeeId }: SearchCaller): BookingReach | null {
    if (grants.anyOf('booking'))
      return { branches: toReadScope(grants.branchesOfModule('booking')) };
    return employeeId === undefined ? null : { ownEmployeeId: employeeId };
  }
}
