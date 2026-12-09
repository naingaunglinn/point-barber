import { randomUUID } from 'node:crypto';

import { LocationType, type Mmk, type VisitDto } from '@point/shared';

import type { FixturePerson, SeededApp } from '../helpers/seeded.js';
import { BRANCH_OF, type WalkinHttp } from '../helpers/walkin-http.js';
import { homeServiceSettings } from './home-service.js';

// add-home-service-visits task 1.6 (design D10) — a STARTED HOME visit of `who` at B3 with its one TRANSPORT_FEE
// line, written by the production HOME START (P4.VIS.03: the address, the fee from B3's setting, then the items).
// `fee` is put into B3's setting first, so the line carries it. Test data only.

export const HOME_ADDRESS = 'No. 5, Example Road, Point 3.0 township';

export async function homeVisit(
  s: SeededApp,
  api: WalkinHttp,
  who: FixturePerson,
  fee: Mmk | number = 6000,
  items: readonly string[] = [],
): Promise<VisitDto> {
  const branch = BRANCH_OF[who];
  if (branch === undefined) throw new Error(`${who} has no fixture branch`);
  await homeServiceSettings(s, { b3: Number(fee) });
  const res = await api.post(
    who,
    '/visits',
    {
      branch_id: branch,
      location_type: LocationType.HOME,
      home_address: HOME_ADDRESS,
      items: items.map((service_id) => ({ service_id })),
    },
    randomUUID(),
  );
  if (res.status !== 201) throw new Error(`HOME START ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as VisitDto;
}
