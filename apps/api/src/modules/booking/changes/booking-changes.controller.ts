import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  type AvailabilityDates,
  type BookingDto,
  type CancelRequest,
  type AvailabilitySlots,
  BookingCancelActor,
  cancelRequestSchema,
  ErrorCode,
  type RescheduleDatesQuery,
  type ReschedulePreviewDto,
  type RescheduleRequest,
  type RescheduleSlotsQuery,
  rescheduleDatesQuerySchema,
  rescheduleRequestSchema,
  rescheduleSlotsQuerySchema,
} from '@point/shared';

import { Can } from '../../../common/access/declarations.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { Bookings } from '../bookings/bookings.js';
import { BOOKING_CANCEL, BookingCancel } from './booking-cancel.js';
import { BOOKING_RESCHEDULE, BookingReschedule } from './booking-reschedule.js';
import { ReschedulePreview } from './reschedule-preview.js';
import { RescheduleReads } from './reschedule-reads.js';

// The reschedule routes (add-booking-reschedule-cancel design D2 · P3-RULE-11 · D-BKG-13 · API-PERM-02): one access
// declaration each — `booking.update` at the booking's branch, or the booked barber himself. The code is fixed; only the
// self-exemption is narrowed: a request that names another barber needs `booking.update` for the branch even from the
// booked barber, and says so before any other work (403 `forbidden`, `context.required` = `booking.update`).
const UPDATE = 'booking.update';
const DELETE = 'booking.delete';

@Controller('v1/bookings')
export class BookingChangesController {
  constructor(
    private readonly preview: ReschedulePreview,
    private readonly reschedule: BookingReschedule,
    private readonly cancelling: BookingCancel,
    private readonly reads: RescheduleReads,
    private readonly bookings: Bookings,
    private readonly prisma: PrismaService,
  ) {}

  /** P3.BKG.07 — the dry run; nothing is locked or written. */
  @Post(':id/reschedule/preview')
  @HttpCode(200)
  @Can(UPDATE, { branch: 'params.id→entity.branch_id', orSelf: 'entity.booked_employee_id' })
  async previewReschedule(
    @Param('id') id: string,
    @ZBody(rescheduleRequestSchema) body: RescheduleRequest,
  ): Promise<ReschedulePreviewDto> {
    await this.assertMayName(id, body.booked_employee_id);
    return this.preview.preview(id, body);
  }

  /** P3.BKG.08 — the reschedule: the booking and `warnings` (always `[]`). */
  @Post(':id/reschedule')
  @HttpCode(200)
  @Can(UPDATE, { branch: 'params.id→entity.branch_id', orSelf: 'entity.booked_employee_id' })
  @Audited({ actions: [BOOKING_RESCHEDULE] })
  async confirmReschedule(
    @Param('id') id: string,
    @ZBody(rescheduleRequestSchema) body: RescheduleRequest,
  ): Promise<BookingDto & { warnings: readonly never[] }> {
    await this.assertMayName(id, body.booked_employee_id);
    const { booking, warnings } = await this.reschedule.apply(id, body);
    return { ...booking, warnings };
  }

  /** P3.BKG.09 — the staff cancel: the booked barber or `booking.delete` at the branch; the reason is mandatory. */
  @Post(':id/cancel')
  @HttpCode(200)
  @Can(DELETE, { branch: 'params.id→entity.branch_id', orSelf: 'entity.booked_employee_id' })
  @Audited({ actions: [BOOKING_CANCEL] })
  cancel(
    @Param('id') id: string,
    @ZBody(cancelRequestSchema) body: CancelRequest,
  ): Promise<BookingDto> {
    return this.cancelling.cancelBooking(id, {
      reason_id: body.reason_id,
      note: body.note,
      actor: BookingCancelActor.STAFF,
    });
  }

  /** P3.BKG.11 — the date strip for this booking. */
  @Get(':id/availability/dates')
  @Can(UPDATE, { branch: 'params.id→entity.branch_id', orSelf: 'entity.booked_employee_id' })
  async dates(
    @Param('id') id: string,
    @ZQuery(rescheduleDatesQuerySchema) query: RescheduleDatesQuery,
  ): Promise<AvailabilityDates> {
    await this.assertMayName(id, query.employee_id);
    return this.reads.dates(id, query);
  }

  /** P3.BKG.12 — the slots of one date for this booking. */
  @Get(':id/availability/slots')
  @Can(UPDATE, { branch: 'params.id→entity.branch_id', orSelf: 'entity.booked_employee_id' })
  async slots(
    @Param('id') id: string,
    @ZQuery(rescheduleSlotsQuerySchema) query: RescheduleSlotsQuery,
  ): Promise<AvailabilitySlots> {
    await this.assertMayName(id, query.employee_id);
    return this.reads.slots(id, query);
  }

  /** Design D2: naming another barber needs the code itself at the booking's branch, not the self path. */
  private async assertMayName(id: string, employeeId: string | undefined): Promise<void> {
    if (employeeId === undefined) return;
    const booking = await this.bookings.peek(this.prisma, id);
    if (booking === null || employeeId === booking.booked_employee_id) return;
    const grants = RequestContext.current()?.grants;
    if (grants?.covers(UPDATE, booking.branch_id) !== true) {
      throw new ProblemException(ErrorCode.FORBIDDEN, 403, { context: { required: UPDATE } });
    }
  }
}
