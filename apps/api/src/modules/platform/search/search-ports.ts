import { Injectable } from '@nestjs/common';
import type {
  BookingSearchHit,
  CustomerQuery,
  CustomerSearchHit,
  SaleSearchHit,
  SearchHit,
} from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';

// The ports of global search (add-global-search design D1 · ADR-001 rule 1): `platform` owns the endpoint
// and imports no other module's tables, so each module answers its own group through a port it registers
// at start-up — the seam of `TodayBranchRegistry` and `ClosureBookings`.

/** The customers group (owner GS1): ACTIVE, non-archived customers, last visit in `scope` first. */
export interface CustomerSearchPort {
  find(db: Tx, query: CustomerQuery, scope: ReadScope, limit: number): Promise<CustomerSearchHit[]>;
}

/** Whose bookings the bookings group may hold: the branches of a booking code, or one barber's own. */
export type BookingReach = { readonly branches: ReadScope } | { readonly ownEmployeeId: string };

/** The bookings group (owner GS2): `business_date` today or later, earliest first. */
export interface BookingSearchPort {
  find(
    db: Tx,
    query: CustomerQuery,
    reach: BookingReach,
    today: string,
    limit: number,
  ): Promise<BookingSearchHit[]>;
}

/** The sales group (owner GS4): FINISHED sales whose receipt number is or starts with `prefix`. */
export interface SaleSearchPort {
  find(db: Tx, prefix: string, branches: ReadScope, limit: number): Promise<SaleSearchHit[]>;
}

/**
 * The employees group (owner GS-A): the employees the caller's Employees screen shows for `q`, every status.
 * The names are in the caller's language, which `people` reads itself (departure from design D1, which
 * passes `locale`: `platform` has no way to know it).
 */
export interface EmployeeSearchPort {
  find(db: Tx, q: string, reach: ReadScope, limit: number): Promise<SearchHit[]>;
}

const missing = (port: string, module: string): Error =>
  new Error(`${port}: nothing registered (${module} not loaded)`);

/** Where `booking`, `sales` and `people` register the ports of their groups. */
@Injectable()
export class SearchPorts {
  private customersPort: CustomerSearchPort | undefined;
  private bookingsPort: BookingSearchPort | undefined;
  private salesPort: SaleSearchPort | undefined;
  private employeesPort: EmployeeSearchPort | undefined;

  useCustomers(port: CustomerSearchPort): void {
    this.customersPort = port;
  }

  useBookings(port: BookingSearchPort): void {
    this.bookingsPort = port;
  }

  useSales(port: SaleSearchPort): void {
    this.salesPort = port;
  }

  useEmployees(port: EmployeeSearchPort): void {
    this.employeesPort = port;
  }

  get customers(): CustomerSearchPort {
    if (this.customersPort === undefined) throw missing('CustomerSearch', 'BookingModule');
    return this.customersPort;
  }

  get bookings(): BookingSearchPort {
    if (this.bookingsPort === undefined) throw missing('BookingSearch', 'BookingModule');
    return this.bookingsPort;
  }

  get sales(): SaleSearchPort {
    if (this.salesPort === undefined) throw missing('SaleSearch', 'SalesModule');
    return this.salesPort;
  }

  get employees(): EmployeeSearchPort {
    if (this.employeesPort === undefined) throw missing('EmployeeSearch', 'PeopleModule');
    return this.employeesPort;
  }
}
