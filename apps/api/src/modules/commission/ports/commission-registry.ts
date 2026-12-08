import { Injectable } from '@nestjs/common';

import type {
  AssignmentUsage,
  CommissionableSales,
  PayrollLockPort,
  PublishedCommission,
} from './commission-ports.js';

// Where `sales` and `payroll` register their ports at start-up (design D1); every `commission` service
// reads them from here. A missing port is a wiring error and throws at first use, as `VisitsRegistry`
// does. `add-commission-estimate` adds the fourth port, `PublishedCommission`.
@Injectable()
export class CommissionRegistry {
  private salesPort: CommissionableSales | undefined;
  private usagePort: AssignmentUsage | undefined;
  private lockPort: PayrollLockPort | undefined;
  private publishedPort: PublishedCommission | undefined;

  useSales(port: CommissionableSales): void {
    this.salesPort = port;
  }

  useUsage(port: AssignmentUsage): void {
    this.usagePort = port;
  }

  useLock(port: PayrollLockPort): void {
    this.lockPort = port;
  }

  usePublished(port: PublishedCommission): void {
    this.publishedPort = port;
  }

  get sales(): CommissionableSales {
    if (this.salesPort === undefined) {
      throw new Error('No CommissionableSales registered (SalesModule not loaded)');
    }
    return this.salesPort;
  }

  get usage(): AssignmentUsage {
    if (this.usagePort === undefined) {
      throw new Error('No AssignmentUsage registered (PayrollModule not loaded)');
    }
    return this.usagePort;
  }

  get payrollLock(): PayrollLockPort {
    if (this.lockPort === undefined) {
      throw new Error('No PayrollLockPort registered (PayrollModule not loaded)');
    }
    return this.lockPort;
  }

  get published(): PublishedCommission {
    if (this.publishedPort === undefined) {
      throw new Error('No PublishedCommission registered (PayrollModule not loaded)');
    }
    return this.publishedPort;
  }
}
