import { ServicePricingMode, type ServiceListItemDto } from '@point/shared';

// The service chips of the START sheet (AD-POS-03 · AD-POS-05 · add-walkin-visit-checkout design D12): the
// first 6 simple services of the branch in catalogue order, as `GET /v1/services?branch_id=&pricing_mode=1`
// returns them. An option service is never a chip (it needs its option chosen in the picker). No usage
// ranking exists in V1. A service with no price at the branch (`unpriced_branch_ids` holds it) is skipped
// before the six are taken, so the sheet never offers a chip the quote would refuse with `not_sold_here`
// (add-service-catalogue design D12 · Recorded reading 13 · P2-RULE-01).

export const START_CHIP_COUNT = 6;

/** Whether the list says the service has no price at this branch (an absent list = priced). */
export const isUnpricedAt = (item: ServiceListItemDto, branchId: string | undefined): boolean =>
  branchId !== undefined && (item.unpriced_branch_ids ?? []).includes(branchId);

export function startChips(
  services: readonly ServiceListItemDto[],
  branchId?: string,
): ServiceListItemDto[] {
  return services
    .filter(
      (item) => item.pricing_mode === ServicePricingMode.SIMPLE && !isUnpricedAt(item, branchId),
    )
    .slice(0, START_CHIP_COUNT);
}
