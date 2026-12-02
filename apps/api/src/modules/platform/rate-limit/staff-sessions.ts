import { Injectable } from '@nestjs/common';

// Whether a request carries a valid staff session (API-LIM-01: such a request is not IP-limited on the
// public paths). `auth` builds on `platform`, so auth registers the check at start-up, the way people
// registers its reads (docs/engineering/module-map.md).
@Injectable()
export class StaffSessions {
  private check: ((cookieHeader: string | undefined) => Promise<boolean>) | undefined;

  use(check: (cookieHeader: string | undefined) => Promise<boolean>): void {
    this.check = check;
  }

  async hasValidSession(cookieHeader: string | undefined): Promise<boolean> {
    if (this.check === undefined)
      throw new Error('StaffSessions: nothing registered (AuthModule not loaded)');
    return this.check(cookieHeader);
  }
}
