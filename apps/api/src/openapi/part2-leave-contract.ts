// The leave schemas and operations of add-leave-requests as OpenAPI Part 2 1.6.0 writes them — copied on
// 02/Dec/2026 from point-sdd docs/api/openapi/part2-catalogue-scheduling.yaml (components.schemas `Leave`,
// `LeaveCreate`, `LeaveUpdate`, `LeavePage`, `AffectedBooking`; the nine paths P2.LV.01 – 09). CI does not check out
// point-sdd, so the copy lives here, as for Parts 2 – 6. Only the members, types, formats, enums and required lists
// are kept; the small bodies of cancel, approve and reject and the answer of the affected-bookings list are inline
// in the contract, so they have no component.

const uuid = { type: 'string', format: 'uuid' };
const date = { type: 'string', format: 'date' };
const dateTime = { type: 'string', format: 'date-time' };
const nullable = (schema: Record<string, unknown>) => ({ ...schema, type: [schema.type, 'null'] });
const reason = { type: ['string', 'null'] };
const dayPortion = { type: 'integer', enum: [1, 2, 3] };

const affectedBooking = {
    type: 'object',
    required: ['booking_id', 'branch_id', 'starts_at', 'ends_at', 'customer_name', 'status'],
    properties: {
      booking_id: uuid,
      branch_id: uuid,
      starts_at: dateTime,
      ends_at: dateTime,
      customer_name: { type: 'string' },
      status: { type: 'integer', enum: [1] },
    },
};

const leave = {
    type: 'object',
    required: [
      'id',
      'employee_id',
      'employee',
      'leave_type_id',
      'leave_type',
      'start_date',
      'end_date',
      'day_portion',
      'status',
      'requested_by_user_id',
      'created_at',
      'updated_at',
    ],
    properties: {
      id: uuid,
      employee_id: uuid,
      employee: {
        type: 'object',
        required: ['id', 'name_mm'],
        properties: { id: uuid, name_mm: { type: 'string' }, name_en: nullable({ type: 'string' }) },
      },
      leave_type_id: uuid,
      leave_type: {
        type: 'object',
        required: ['id', 'name_mm', 'name_en', 'is_paid'],
        properties: {
          id: uuid,
          name_mm: { type: 'string' },
          name_en: nullable({ type: 'string' }),
          is_paid: { type: 'boolean' },
        },
      },
      start_date: date,
      end_date: date,
      day_portion: dayPortion,
      status: { type: 'integer', enum: [0, 1, 2, 3] },
      reason,
      requested_by_user_id: uuid,
      decided_by_user_id: nullable(uuid),
      decided_at: nullable(dateTime),
      decision_note: reason,
      cancelled_by_user_id: nullable(uuid),
      cancelled_at: nullable(dateTime),
      affected_bookings: { type: 'array', items: affectedBooking },
      created_at: dateTime,
      updated_at: dateTime,
    },
};

export const LEAVE_SCHEMAS: Record<string, Record<string, unknown>> = {
  AffectedBooking: affectedBooking,
  Leave: leave,
  LeavePage: {
    type: 'object',
    required: ['items', 'next_cursor'],
    properties: {
      items: { type: 'array', items: leave },
      next_cursor: { type: ['string', 'null'] },
      total: { type: ['integer', 'null'] },
    },
  },
  LeaveCreate: {
    type: 'object',
    required: ['leave_type_id', 'start_date', 'end_date', 'day_portion'],
    properties: {
      employee_id: nullable(uuid),
      leave_type_id: uuid,
      start_date: date,
      end_date: date,
      day_portion: dayPortion,
      reason,
    },
  },
  LeaveUpdate: {
    type: 'object',
    required: ['expected_updated_at'],
    properties: {
      leave_type_id: uuid,
      start_date: date,
      end_date: date,
      day_portion: dayPortion,
      reason,
      expected_updated_at: dateTime,
    },
  },
};

/** `<method> <path>` → operation id, parameter names in order, request body and success answer (P2.LV.01 – 09). */
export const LEAVE_OPERATIONS: Record<
  string,
  { operationId: string; parameters: string[]; body?: string; status: string; answer?: string }
> = {
  'get /leaves': {
    operationId: 'leaveList',
    parameters: ['branch_id', 'employee_id', 'status', 'from', 'to', 'cursor', 'limit'],
    status: '200',
    answer: 'LeavePage',
  },
  'post /leaves': {
    operationId: 'leaveCreate',
    parameters: ['X-Requested-With'],
    body: 'LeaveCreate',
    status: '201',
    answer: 'Leave',
  },
  'get /me/leaves': {
    operationId: 'myLeaves',
    parameters: ['status', 'cursor', 'limit'],
    status: '200',
    answer: 'LeavePage',
  },
  'get /leaves/{id}': {
    operationId: 'leaveGet',
    parameters: ['id'],
    status: '200',
    answer: 'Leave',
  },
  'patch /leaves/{id}': {
    operationId: 'leaveUpdate',
    parameters: ['X-Requested-With', 'id'],
    body: 'LeaveUpdate',
    status: '200',
    answer: 'Leave',
  },
  'post /leaves/{id}/cancel': {
    operationId: 'leaveCancel',
    parameters: ['X-Requested-With', 'id'],
    status: '200',
    answer: 'Leave',
  },
  'post /leaves/{id}/approve': {
    operationId: 'leaveApprove',
    parameters: ['X-Requested-With', 'id'],
    status: '200',
    answer: 'Leave',
  },
  'post /leaves/{id}/reject': {
    operationId: 'leaveReject',
    parameters: ['X-Requested-With', 'id'],
    status: '200',
    answer: 'Leave',
  },
  'get /leaves/{id}/affected-bookings': {
    operationId: 'leaveAffectedBookings',
    parameters: ['id'],
    status: '200',
  },
};
