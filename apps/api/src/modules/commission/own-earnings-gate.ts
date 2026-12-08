import { Injectable } from '@nestjs/common';

import { PeopleDirectory } from '../people/index.js';
import { SettingsReader } from '../platform/index.js';

// The own-earnings flag, in one function (add-commission-estimate design D4 · D-DSH-03 · P1-RULE-06 · AD-PERM-05):
// `COALESCE(employees.show_own_earnings, dashboard.show_own_earnings_all)`. Every read that carries a barber's own
// sales or commission asks this and nothing else; `/me` computes the same value in `me.service.ts` and a parity test
// keeps the two equal. At most two statements and no cache — a flag changed in between acts on the next call.
const EARNINGS_SWITCH = 'dashboard.show_own_earnings_all' as const;

@Injectable()
export class OwnEarningsGate {
  constructor(
    private readonly directory: PeopleDirectory,
    private readonly settings: SettingsReader,
  ) {}

  async isOn(employeeId: string): Promise<boolean> {
    const override = await this.directory.ownEarningsOverride(employeeId);
    if (override !== null) return override;
    const values = await this.settings.effective([EARNINGS_SWITCH]);
    return values[EARNINGS_SWITCH];
  }
}
