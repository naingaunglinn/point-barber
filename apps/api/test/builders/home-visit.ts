import { randomUUID } from 'node:crypto';

import { LocationType, type Mmk, SaleItemLineType, type VisitDto } from '@point/shared';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import type { FixturePerson } from '../helpers/seeded.js';
import type { WalkinHttp } from '../helpers/walkin-http.js';

// add-home-service-visits task 1.6 (design D10) — a STARTED HOME visit of `who` at B3 with its one TRANSPORT_FEE
// line, until the HOME START of part A2 writes both (it needs `add-booking-visit-start`'s writer, which is not on
// main yet). The visit starts through the production walk-in START; the two members of the location and the
// fee line are then written the way DB Part 4 holds them (`visits_home_chk`, `sale_items_type_refs_chk`:
// `line_type` 3, quantity 1, no service, product, booking item or performer, list = unit = fee). Test data only.

export const HOME_ADDRESS = 'No. 5, Example Road, Point 3.0 township';

export async function homeVisit(
  prisma: PrismaService,
  api: WalkinHttp,
  who: FixturePerson,
  fee: Mmk | number = 6000,
): Promise<VisitDto> {
  const visit = await api.start(who, []);
  await prisma.visits.update({
    where: { id: visit.id },
    data: { location_type: LocationType.HOME, home_address: HOME_ADDRESS },
  });
  await prisma.sale_items.create({
    data: {
      id: randomUUID(),
      sale_id: visit.sale.id,
      sort_order: 1,
      line_type: SaleItemLineType.TRANSPORT_FEE,
      description_mm: 'ကားခ',
      description_en: 'Transport fee',
      quantity: 1,
      list_price_amount: BigInt(fee),
      unit_price_amount: BigInt(fee),
    },
  });
  await prisma.sales.update({
    where: { id: visit.sale.id },
    data: { subtotal_amount: BigInt(fee), total_amount: BigInt(fee) },
  });
  return visit;
}
