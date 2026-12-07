import { Injectable } from '@nestjs/common';

import { SettingsReader } from '../../platform/index.js';

// The company setting that names the refund write-off reason (P1.SET.03 · add-product-lines design D10 ·
// PL4 ★): the reasons list marks the reason it points at (`used_by_setting`) and a disable of that reason is
// refused. The value is read through the settings reader — a plain read with no cache, so a change that has
// committed is seen by the next call; a disable calls it after it holds the reason row `FOR UPDATE`, which the
// setting's own write (`FOR SHARE` on the reason) never lets overlap.

/** The key of the write-off reason setting (`settings.json`, module `stock`). */
export const WRITE_OFF_SETTING_KEY = 'stock.refund_damaged_reason_id';

@Injectable()
export class WriteOffSetting {
  constructor(private readonly settings: SettingsReader) {}

  /** The id of the reason the key points at now: the company value, else the default (the seeded reason). */
  async reasonId(): Promise<string> {
    const values = await this.settings.effective([WRITE_OFF_SETTING_KEY]);
    return values[WRITE_OFF_SETTING_KEY];
  }
}
