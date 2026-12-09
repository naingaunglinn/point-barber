import type { PublicReschedulePreviewDto } from '@point/shared';

import { toPreviewDto } from '../changes/reschedule-preview.js';
import type { ReschedulePlan } from '../changes/reschedule-planner.js';

// `PublicReschedulePreview` (P3.PUB.10 · API-PUB-02 · add-public-booking-manage design D1): #38's preview of a plan with
// the barber named `employee_id` and without `booking_id`, the block times and `buffer_minutes` — the customer sees the
// booking as the manage page does. The same shape is the `context.preview` of the public 409 `price_changed`.
export function toPublicPreviewDto(plan: ReschedulePlan): PublicReschedulePreviewDto {
  const { current, proposed, ...rest } = toPreviewDto(plan);
  return {
    available: rest.available,
    unavailable_reason: rest.unavailable_reason,
    current: {
      starts_at: current.starts_at,
      ends_at: current.ends_at,
      employee_id: current.booked_employee_id,
      location_type: current.location_type,
      total_amount: current.total_amount,
    },
    proposed: {
      starts_at: proposed.starts_at,
      ends_at: proposed.ends_at,
      employee_id: proposed.booked_employee_id,
      location_type: proposed.location_type,
      transport_fee_amount: proposed.transport_fee_amount,
      items: proposed.items.map(({ buffer_minutes: _buffer, ...item }) => item),
      removed_item_ids: proposed.removed_item_ids,
      total_amount: proposed.total_amount,
    },
    price_change: rest.price_change,
  };
}
