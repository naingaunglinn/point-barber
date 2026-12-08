// The bookings list schema and operation of add-booking-list as OpenAPI Part 3 1.2.0 writes them — copied on
// 07/Dec/2026 from point-sdd docs/api/openapi/part3-customers-booking.yaml (components.schemas `BookingListItem`,
// path `/bookings` `get` `bookingList`). CI does not check out point-sdd, so the copy lives here, as for Parts 2 – 6.
// Only the members, types, formats, enums and required lists are kept.

const uuid = { type: 'string', format: 'uuid' };

export const BOOKING_LIST_SCHEMAS: Record<string, Record<string, unknown>> = {
  BookingListItem: {
    type: 'object',
    required: [
      'id',
      'branch_id',
      'business_date',
      'starts_at',
      'ends_at',
      'customer_id',
      'customer_name',
      'booked_employee',
      'channel',
      'location_type',
      'status',
      'total_amount',
    ],
    properties: {
      id: uuid,
      branch_id: uuid,
      business_date: { type: 'string', format: 'date' },
      starts_at: { type: 'string', format: 'date-time' },
      ends_at: { type: 'string', format: 'date-time' },
      customer_id: uuid,
      customer_name: { type: 'string' },
      services_label_mm: { type: 'string' },
      services_label_en: { type: ['string', 'null'] },
      booked_employee: {
        type: 'object',
        required: ['id', 'display_name'],
        properties: { id: uuid, display_name: { type: 'string' } },
      },
      channel: { type: 'integer', enum: [1, 2] },
      location_type: { type: 'integer', enum: [1, 2] },
      status: { type: 'integer', enum: [0, 1, 2, 3] },
      total_amount: { type: 'integer' },
    },
  },
};

export const BOOKING_LIST_OPERATION = {
  operationId: 'bookingList',
  parameters: [
    'branch_id',
    'employee_id',
    'customer_id',
    'status',
    'channel',
    'location_type',
    'from',
    'to',
    'q',
    'sort',
    'cursor',
    'limit',
  ],
  status: '200',
  item: 'BookingListItem',
} as const;
