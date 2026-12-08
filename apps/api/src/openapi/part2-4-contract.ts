// The response schemas of add-walkin-visit-checkout as the Part 2 / 3 / 4 OpenAPI files write them —
// copied on 15/Oct/2026 from point-sdd docs/api/openapi: part2-catalogue-scheduling.yaml v1.4.0,
// part3-customers-booking.yaml v1.1.0, part4-visits-sales-payments.yaml v1.2.0 (components.schemas,
// with every schema they reference). CI does not check out point-sdd, so the copy lives here, as for
// Part 1 (part1-parity.test.ts). Only the members, types, formats, enums and required lists are kept;
// descriptions and bounds are dropped. The full comparison (`openapi:check`) is add-ci-guard-rails.

export const PART2_4_SCHEMAS: Record<string, Record<string, unknown>> = {
  QuoteItem: {
    type: 'object',
    required: ['service_id', 'sold'],
    properties: {
      service_id: { type: 'string', format: 'uuid' },
      service_variant_id: { type: ['string', 'null'], format: 'uuid' },
      sold: { type: 'boolean' },
      reason: {
        type: ['string', 'null'],
        enum: ['not_sold_here', 'variant_required', 'service_inactive', 'category_inactive', null],
      },
      unit_price_amount: { type: ['integer', 'null'] },
      duration_minutes: { type: ['integer', 'null'] },
      buffer_minutes: { type: ['integer', 'null'] },
      price_source: { type: ['integer', 'null'], enum: [1, 2, 3, 4, null] },
    },
  },
  Quote: {
    type: 'object',
    required: [
      'branch_id',
      'location_type',
      'date',
      'complete',
      'items',
      'transport_fee_amount',
      'subtotal_amount',
      'duration_minutes',
      'block_minutes',
    ],
    properties: {
      branch_id: { type: 'string', format: 'uuid' },
      location_type: { type: 'integer', enum: [1, 2] },
      date: { type: 'string', format: 'date' },
      employee_id: { type: ['string', 'null'], format: 'uuid' },
      complete: { type: 'boolean' },
      items: { type: 'array', items: { $ref: '#/components/schemas/QuoteItem' } },
      transport_fee_amount: { type: 'integer' },
      subtotal_amount: { type: 'integer' },
      duration_minutes: { type: 'integer' },
      block_minutes: { type: 'integer' },
    },
  },
  DurationRange: {
    type: 'object',
    required: ['min', 'max'],
    properties: { min: { type: 'integer' }, max: { type: 'integer' } },
  },
  ServiceListItem: {
    type: 'object',
    required: [
      'id',
      'category_id',
      'name_mm',
      'name_en',
      'pricing_mode',
      'buffer_minutes',
      'status',
      'show_on_website',
      'branch_ids',
      'updated_at',
    ],
    properties: {
      id: { type: 'string', format: 'uuid' },
      category_id: { type: 'string', format: 'uuid' },
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      pricing_mode: { type: 'integer', enum: [1, 2] },
      buffer_minutes: { type: 'integer' },
      status: { type: 'integer', enum: [0, 1] },
      show_on_website: { type: 'boolean' },
      sort_order: { type: 'integer' },
      branch_ids: { type: 'array', items: { type: 'string', format: 'uuid' } },
      unpriced_branch_ids: { type: 'array', items: { type: 'string', format: 'uuid' } },
      duration_range: { $ref: '#/components/schemas/DurationRange' },
      archived_at: { type: ['string', 'null'], format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
      sold_here: { type: 'boolean' },
    },
  },
  Category: {
    type: 'object',
    required: ['id', 'name_mm', 'name_en', 'sort_order', 'status', 'updated_at'],
    properties: {
      id: { type: 'string', format: 'uuid' },
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      sort_order: { type: 'integer' },
      status: { type: 'integer', enum: [0, 1] },
      service_count: { type: 'integer' },
      archived_at: { type: ['string', 'null'], format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
    },
  },
  // add-service-catalogue task 2.1 — copied on 15/Nov/2026 from part2-catalogue-scheduling.yaml
  // v1.6.0: the request bodies of P2.CAT.02 / 03 and P2.SVC.02 / 04 and the ServiceBranch item. The
  // members this change does not build yet are listed in ABSENT of part2-4-parity.test.ts.
  CategoryCreate: {
    type: 'object',
    required: ['name_mm'],
    properties: {
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      sort_order: { type: 'integer' },
    },
  },
  CategoryUpdate: {
    type: 'object',
    required: ['expected_updated_at'],
    properties: {
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      status: { type: 'integer', enum: [0, 1] },
      expected_updated_at: { type: 'string', format: 'date-time' },
    },
  },
  ServiceBranch: {
    type: 'object',
    required: ['branch_id', 'sold', 'duration_minutes'],
    properties: {
      branch_id: { type: 'string', format: 'uuid' },
      sold: { type: 'boolean' },
      duration_minutes: { type: 'integer' },
    },
  },
  ServiceCreate: {
    type: 'object',
    required: ['category_id', 'name_mm', 'pricing_mode'],
    properties: {
      category_id: { type: 'string', format: 'uuid' },
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      description_mm: { type: ['string', 'null'] },
      description_en: { type: ['string', 'null'] },
      pricing_mode: { type: 'integer', enum: [1, 2] },
      buffer_minutes: { type: 'integer' },
      show_on_website: { type: 'boolean' },
      public_description_mm: { type: ['string', 'null'] },
      public_description_en: { type: ['string', 'null'] },
      image_attachment_id: { type: ['string', 'null'], format: 'uuid' },
      branches: { type: 'array', items: { $ref: '#/components/schemas/ServiceBranch' } },
      options: { $ref: '#/components/schemas/OptionsSet' },
    },
  },
  ServiceUpdate: {
    type: 'object',
    required: ['expected_updated_at'],
    properties: {
      category_id: { type: 'string', format: 'uuid' },
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      description_mm: { type: ['string', 'null'] },
      description_en: { type: ['string', 'null'] },
      pricing_mode: { type: 'integer', enum: [1, 2] },
      buffer_minutes: { type: 'integer' },
      show_on_website: { type: 'boolean' },
      public_description_mm: { type: ['string', 'null'] },
      public_description_en: { type: ['string', 'null'] },
      image_attachment_id: { type: ['string', 'null'], format: 'uuid' },
      status: { type: 'integer', enum: [0, 1] },
      expected_updated_at: { type: 'string', format: 'date-time' },
    },
  },
  // add-service-catalogue task 3.5 — `Service` (P2.SVC.03) copied on 20/Nov/2026 from
  // part2-catalogue-scheduling.yaml v1.6.0; add-option-services task 1.3 (30/Nov/2026, same file) adds the
  // option schemas it references: OptionValue, OptionGroup, Variant, OptionsView, OptionsSet, VariantCell.
  OptionValue: {
    type: 'object',
    required: ['id', 'name_mm', 'name_en', 'sort_order'],
    properties: {
      id: { type: 'string', format: 'uuid' },
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      sort_order: { type: 'integer' },
    },
  },
  OptionGroup: {
    type: 'object',
    required: ['id', 'name_mm', 'name_en', 'sort_order', 'values'],
    properties: {
      id: { type: 'string', format: 'uuid' },
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      sort_order: { type: 'integer' },
      values: { type: 'array', items: { $ref: '#/components/schemas/OptionValue' } },
    },
  },
  Variant: {
    type: 'object',
    required: ['id', 'value_ids', 'variant_key', 'sold_at_branch_ids'],
    properties: {
      id: { type: 'string', format: 'uuid' },
      value_ids: { type: 'array', items: { type: 'string', format: 'uuid' } },
      variant_key: { type: 'string' },
      sold_at_branch_ids: { type: 'array', items: { type: 'string', format: 'uuid' } },
    },
  },
  OptionsView: {
    type: 'object',
    required: ['groups', 'variants'],
    properties: {
      groups: { type: 'array', items: { $ref: '#/components/schemas/OptionGroup' } },
      variants: { type: 'array', items: { $ref: '#/components/schemas/Variant' } },
    },
  },
  OptionsSet: {
    type: 'object',
    required: ['groups'],
    properties: {
      groups: {
        type: 'array',
        items: {
          type: 'object',
          required: ['name_mm', 'values'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            name_mm: { type: 'string' },
            name_en: { type: ['string', 'null'] },
            values: {
              type: 'array',
              items: {
                type: 'object',
                required: ['name_mm'],
                properties: {
                  id: { type: 'string', format: 'uuid' },
                  name_mm: { type: 'string' },
                  name_en: { type: ['string', 'null'] },
                },
              },
            },
          },
        },
      },
    },
  },
  VariantCell: {
    type: 'object',
    required: ['id', 'value_ids', 'label_mm', 'label_en', 'sold'],
    properties: {
      id: { type: 'string', format: 'uuid' },
      value_ids: { type: 'array', items: { type: 'string', format: 'uuid' } },
      label_mm: { type: 'string' },
      label_en: { type: ['string', 'null'] },
      price_amount: { type: ['integer', 'null'] },
      duration_minutes: { type: ['integer', 'null'] },
      sold: { type: 'boolean' },
    },
  },
  // add-service-prices task 2.1 / 5.3 — the price grid schemas of P2.PRC.01 – 05, copied on 02/Dec/2026 from
  // part2-catalogue-scheduling.yaml v1.6.0 (PriceCell, PriceGrid, PriceGridWrite, PriceRow, PriceRowPage).
  PriceCell: {
    type: 'object',
    required: ['price_amount'],
    properties: {
      service_variant_id: { type: ['string', 'null'], format: 'uuid' },
      employee_id: { type: ['string', 'null'], format: 'uuid' },
      price_amount: { type: ['integer', 'null'] },
      duration_minutes: { type: ['integer', 'null'] },
      inherited_from_branch: { type: 'boolean' },
    },
  },
  PriceGrid: {
    type: 'object',
    required: ['branch_id', 'location_type', 'as_of', 'cells', 'scheduled'],
    properties: {
      branch_id: { type: 'string', format: 'uuid' },
      location_type: { type: 'integer', enum: [1, 2] },
      as_of: { type: 'string', format: 'date' },
      effective_from: { type: ['string', 'null'], format: 'date' },
      effective_to: { type: ['string', 'null'], format: 'date' },
      cells: { type: 'array', items: { $ref: '#/components/schemas/PriceCell' } },
      scheduled: {
        type: 'array',
        items: {
          type: 'object',
          required: ['effective_from', 'cells'],
          properties: {
            effective_from: { type: 'string', format: 'date' },
            cells: { type: 'array', items: { $ref: '#/components/schemas/PriceCell' } },
          },
        },
      },
    },
  },
  PriceGridWrite: {
    type: 'object',
    required: ['branch_id', 'location_type', 'effective_from', 'cells'],
    properties: {
      branch_id: { type: 'string', format: 'uuid' },
      location_type: { type: 'integer', enum: [1, 2] },
      effective_from: { type: 'string', format: 'date' },
      cells: { type: 'array', items: { $ref: '#/components/schemas/PriceCell' } },
    },
  },
  PriceRow: {
    type: 'object',
    required: [
      'id',
      'service_variant_id',
      'location_type',
      'employee_id',
      'price_amount',
      'effective_from',
      'effective_to',
      'created_at',
    ],
    properties: {
      id: { type: 'string', format: 'uuid' },
      branch_id: { type: 'string', format: 'uuid' },
      service_variant_id: { type: ['string', 'null'], format: 'uuid' },
      location_type: { type: 'integer', enum: [1, 2] },
      employee_id: { type: ['string', 'null'], format: 'uuid' },
      price_amount: { type: 'integer' },
      duration_minutes: { type: ['integer', 'null'] },
      effective_from: { type: 'string', format: 'date' },
      effective_to: { type: ['string', 'null'], format: 'date' },
      created_at: { type: 'string', format: 'date-time' },
      archived_at: { type: ['string', 'null'], format: 'date-time' },
    },
  },
  PriceRowPage: {
    type: 'object',
    required: ['items', 'next_cursor'],
    properties: {
      items: { type: 'array', items: { $ref: '#/components/schemas/PriceRow' } },
      next_cursor: { type: ['string', 'null'] },
      total: { type: ['integer', 'null'] },
    },
  },
  Service: {
    type: 'object',
    required: [
      'id',
      'category_id',
      'name_mm',
      'name_en',
      'pricing_mode',
      'buffer_minutes',
      'status',
      'show_on_website',
      'branches',
      'options',
      'updated_at',
    ],
    properties: {
      id: { type: 'string', format: 'uuid' },
      category_id: { type: 'string', format: 'uuid' },
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      pricing_mode: { type: 'integer', enum: [1, 2] },
      buffer_minutes: { type: 'integer' },
      status: { type: 'integer', enum: [0, 1] },
      show_on_website: { type: 'boolean' },
      sort_order: { type: 'integer' },
      branch_ids: { type: 'array', items: { type: 'string', format: 'uuid' } },
      unpriced_branch_ids: { type: 'array', items: { type: 'string', format: 'uuid' } },
      duration_range: { $ref: '#/components/schemas/DurationRange' },
      archived_at: { type: ['string', 'null'], format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
      description_mm: { type: ['string', 'null'] },
      description_en: { type: ['string', 'null'] },
      public_description_mm: { type: ['string', 'null'] },
      public_description_en: { type: ['string', 'null'] },
      image_attachment_id: { type: ['string', 'null'], format: 'uuid' },
      image_url: { type: ['string', 'null'], format: 'uri-reference' },
      branches: { type: 'array', items: { $ref: '#/components/schemas/ServiceBranch' } },
      options: { $ref: '#/components/schemas/OptionsView' },
    },
  },
  UpcomingBooking: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      starts_at: { type: 'string', format: 'date-time' },
      branch_id: { type: 'string', format: 'uuid' },
      booked_employee_id: { type: 'string', format: 'uuid' },
    },
    required: ['id', 'starts_at', 'branch_id'],
  },
  CustomerLookup: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      name: { type: 'string' },
      phone: { type: 'string' },
      status: { type: 'integer', enum: [0, 1] },
      notes: { type: ['string', 'null'] },
      last_visit_at: { type: ['string', 'null'], format: 'date-time' },
      upcoming_bookings: { type: 'array', items: { $ref: '#/components/schemas/UpcomingBooking' } },
    },
    required: ['id', 'name', 'phone', 'status', 'upcoming_bookings'],
  },
  // add-customer-management task 1.7 — copied on 16/Nov/2026 from part3-customers-booking.yaml v1.2.0
  // (CM1 – CM5): the customer DTOs and bodies of P3.CUS.01 / 03 – 09. Part 3 gives the two 409 contexts
  // no schema of their own; they are written from the `Problem.context` description ("already_exists →
  // customer_id, status, archived; customer_has_active_bookings → count").
  CustomerCreate: {
    type: 'object',
    required: ['name', 'phone'],
    properties: {
      name: { type: 'string' },
      phone: { type: 'string' },
      notes: { type: ['string', 'null'] },
    },
  },
  CustomerUpdate: {
    type: 'object',
    required: ['expected_updated_at'],
    properties: {
      name: { type: 'string' },
      phone: { type: 'string' },
      notes: { type: ['string', 'null'] },
      expected_updated_at: { type: 'string', format: 'date-time' },
    },
  },
  CustomerListItem: {
    type: 'object',
    required: ['id', 'name', 'phone', 'phone_normalized', 'status', 'visit_count'],
    properties: {
      id: { type: 'string', format: 'uuid' },
      name: { type: 'string' },
      phone: { type: 'string' },
      phone_normalized: { type: 'string' },
      status: { type: 'integer', enum: [0, 1] },
      archived_at: { type: ['string', 'null'], format: 'date-time' },
      last_visit_at: { type: ['string', 'null'], format: 'date-time' },
      visit_count: { type: 'integer' },
    },
  },
  CustomerStats: {
    type: 'object',
    required: [
      'visit_count',
      'total_spent_amount',
      'no_show_count',
      'cancelled_count',
      'preferred_employee',
      'scope_note',
    ],
    properties: {
      visit_count: { type: 'integer' },
      total_spent_amount: { type: 'integer' },
      last_visit_at: { type: ['string', 'null'], format: 'date-time' },
      no_show_count: { type: 'integer' },
      cancelled_count: { type: 'integer' },
      preferred_employee: {
        oneOf: [
          {
            type: 'object',
            required: ['id', 'display_name'],
            properties: {
              id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
          },
          { type: 'null' },
        ],
      },
      scope_note: { type: 'string', enum: ['read_scope', 'company'] },
    },
  },
  Customer: {
    allOf: [
      { $ref: '#/components/schemas/CustomerListItem' },
      {
        type: 'object',
        required: ['stats', 'upcoming_bookings', 'created_at', 'updated_at'],
        properties: {
          notes: { type: ['string', 'null'] },
          stats: { $ref: '#/components/schemas/CustomerStats' },
          upcoming_bookings: {
            type: 'array',
            items: { $ref: '#/components/schemas/UpcomingBooking' },
          },
          created_at: { type: 'string', format: 'date-time' },
          updated_at: { type: 'string', format: 'date-time' },
        },
      },
    ],
  },
  TimelineEntry: {
    type: 'object',
    required: ['type', 'id', 'at', 'branch_id', 'status'],
    properties: {
      type: { type: 'string', enum: ['booking', 'visit', 'sale'] },
      id: { type: 'string', format: 'uuid' },
      at: { type: 'string', format: 'date-time' },
      branch_id: { type: 'string', format: 'uuid' },
      status: { type: 'integer' },
      employee: {
        type: 'object',
        required: ['id', 'display_name'],
        properties: { id: { type: 'string', format: 'uuid' }, display_name: { type: 'string' } },
      },
      services_label_mm: { type: ['string', 'null'] },
      services_label_en: { type: ['string', 'null'] },
      total_amount: { type: ['integer', 'null'] },
      receipt_number: { type: ['string', 'null'] },
      cancel_reason: {
        oneOf: [
          {
            type: 'object',
            properties: {
              name_mm: { type: 'string' },
              name_en: { type: ['string', 'null'] },
              system_code: { type: ['integer', 'null'] },
            },
          },
          { type: 'null' },
        ],
      },
    },
  },
  AlreadyExistsContext: {
    type: 'object',
    required: ['customer_id', 'status', 'archived'],
    properties: {
      customer_id: { type: 'string', format: 'uuid' },
      status: { type: 'integer', enum: [0, 1] },
      archived: { type: 'boolean' },
    },
  },
  ActiveBookingsContext: {
    type: 'object',
    required: ['count'],
    properties: { count: { type: 'integer' } },
  },
  SaleItem: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      sort_order: { type: 'integer' },
      line_type: { type: 'integer', enum: [1, 2, 3] },
      service_id: { type: ['string', 'null'], format: 'uuid' },
      service_variant_id: { type: ['string', 'null'], format: 'uuid' },
      product_id: { type: ['string', 'null'], format: 'uuid' },
      booking_item_id: { type: ['string', 'null'], format: 'uuid' },
      performed_by: {
        oneOf: [
          {
            type: 'object',
            properties: {
              id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
      effective_performed_by: {
        oneOf: [
          {
            type: 'object',
            properties: {
              id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
      description_mm: { type: 'string' },
      description_en: { type: ['string', 'null'] },
      quantity: { type: 'integer' },
      list_price_amount: { type: 'integer' },
      unit_price_amount: { type: 'integer' },
      price_overridden: { type: 'boolean' },
      price_override_reason: { type: ['string', 'null'] },
      price_override_by: {
        oneOf: [
          {
            type: 'object',
            properties: {
              user_id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['user_id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
      line_discount_amount: { type: 'integer' },
      line_total_amount: { type: 'integer' },
      refunded_amount: { type: 'integer' },
      added_reason: { type: ['string', 'null'] },
      removed_at: { type: ['string', 'null'], format: 'date-time' },
      removed_by: {
        oneOf: [
          {
            type: 'object',
            properties: {
              user_id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['user_id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
      removed_reason: { type: ['string', 'null'] },
    },
    required: [
      'id',
      'sort_order',
      'line_type',
      'description_mm',
      'quantity',
      'list_price_amount',
      'unit_price_amount',
      'price_overridden',
      'line_discount_amount',
      'line_total_amount',
      'refunded_amount',
    ],
  },
  // add-payment-collector-picker task 1.2 — copied on 26/Nov/2026 from part4-visits-sales-payments.yaml
  // (components.schemas.Collector).
  Collector: {
    type: 'object',
    required: ['employee_id', 'display_name', 'clocked_in', 'is_default'],
    properties: {
      employee_id: { type: 'string', format: 'uuid' },
      display_name: { type: 'string' },
      clocked_in: { type: 'boolean' },
      is_default: { type: 'boolean' },
    },
  },
  Payment: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      sale_id: { type: 'string', format: 'uuid' },
      payment_method: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          code: { type: 'string' },
          name_mm: { type: 'string' },
          name_en: { type: ['string', 'null'] },
          kind: { type: 'integer', enum: [1, 2, 3, 4] },
        },
        required: ['id', 'code', 'name_mm', 'kind'],
      },
      effective_payment_method: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          code: { type: 'string' },
          name_mm: { type: 'string' },
          name_en: { type: ['string', 'null'] },
          kind: { type: 'integer', enum: [1, 2, 3, 4] },
        },
        required: ['id', 'code', 'name_mm', 'kind'],
      },
      amount: { type: 'integer' },
      external_reference: { type: ['string', 'null'] },
      collected_by: {
        type: 'object',
        properties: { id: { type: 'string', format: 'uuid' }, display_name: { type: 'string' } },
        required: ['id', 'display_name'],
      },
      effective_collected_by: {
        type: 'object',
        properties: { id: { type: 'string', format: 'uuid' }, display_name: { type: 'string' } },
        required: ['id', 'display_name'],
      },
      received_at: { type: 'string', format: 'date-time' },
      recorded_by: {
        type: 'object',
        properties: {
          user_id: { type: 'string', format: 'uuid' },
          display_name: { type: 'string' },
        },
        required: ['user_id', 'display_name'],
      },
      requires_verification: { type: 'boolean' },
      verified_at: { type: ['string', 'null'], format: 'date-time' },
      verified_by: {
        oneOf: [
          {
            type: 'object',
            properties: {
              user_id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['user_id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
      voided_at: { type: ['string', 'null'], format: 'date-time' },
      voided_by: {
        oneOf: [
          {
            type: 'object',
            properties: {
              user_id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['user_id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
      void_reason: { type: ['string', 'null'] },
      created_at: { type: 'string', format: 'date-time' },
    },
    required: [
      'id',
      'sale_id',
      'payment_method',
      'effective_payment_method',
      'amount',
      'collected_by',
      'effective_collected_by',
      'received_at',
      'recorded_by',
      'requires_verification',
      'created_at',
    ],
  },
  // add-daily-closing task 1.6 — P4.PAY.01 (OpenAPI Part 4 v1.7 `PaymentListItem`).
  PaymentListItem: {
    allOf: [
      { $ref: '#/components/schemas/Payment' },
      {
        type: 'object',
        properties: {
          branch_id: { type: 'string', format: 'uuid' },
          receipt_number: { type: ['string', 'null'] },
          sale_status: { type: 'integer', enum: [0, 1, 2] },
          sale_business_date: { type: ['string', 'null'], format: 'date' },
        },
        required: ['branch_id', 'sale_status'],
      },
    ],
  },
  PaymentMethod: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      code: { type: 'string' },
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      kind: { type: 'integer', enum: [1, 2, 3, 4] },
      is_cash: { type: 'boolean' },
      requires_reference: { type: 'boolean' },
      requires_verification: { type: 'boolean' },
      reference_regex: { type: ['string', 'null'] },
      is_system: { type: 'boolean' },
      sort_order: { type: 'integer' },
      status: { type: 'integer', enum: [0, 1] },
      archived_at: { type: ['string', 'null'], format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
    },
    required: [
      'id',
      'code',
      'name_mm',
      'kind',
      'is_cash',
      'requires_reference',
      'requires_verification',
      'is_system',
      'sort_order',
      'status',
    ],
  },
  // add-payment-methods-admin task 1.5 — copied from part4-visits-sales-payments.yaml (v1.2 + the
  // 1.3 additions of that change): the request bodies of P4.PMT.02 / 03.
  PaymentMethodCreate: {
    type: 'object',
    properties: {
      code: { type: 'string' },
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      kind: { type: 'integer', enum: [1, 2, 3, 4] },
      requires_reference: { type: 'boolean' },
      requires_verification: { type: 'boolean' },
      reference_regex: { type: ['string', 'null'] },
      sort_order: { type: 'integer' },
    },
    required: ['code', 'name_mm', 'kind'],
  },
  PaymentMethodUpdate: {
    type: 'object',
    properties: {
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      requires_reference: { type: 'boolean' },
      requires_verification: { type: 'boolean' },
      reference_regex: { type: ['string', 'null'] },
      status: { type: 'integer', enum: [0, 1] },
      expected_updated_at: { type: 'string', format: 'date-time' },
    },
    required: ['expected_updated_at'],
  },
  RefundSummary: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      kind: { type: 'integer', enum: [1, 2] },
      amount: { type: 'integer' },
      refund_receipt_number: { type: 'string' },
      refunded_at: { type: 'string', format: 'date-time' },
      automatic_change: { type: 'boolean' },
    },
    required: ['id', 'kind', 'amount', 'refund_receipt_number', 'refunded_at', 'automatic_change'],
  },
  // add-refunds task 1.5 — copied from part4-visits-sales-payments.yaml (v1.7): P4.RFD.01 – 03.
  // `RefundItemCreate.quantity` is `minimum: 1` there and `minimum: 0` here (RF-7, owner 19/Nov/2026,
  // point-sdd #40 comment 6999872108 item 4; API Part 4 v1.8); bounds are not compared.
  RefundItemCreate: {
    type: 'object',
    properties: {
      sale_item_id: { type: 'string', format: 'uuid' },
      quantity: { type: 'integer' },
      amount: { type: 'integer' },
      back_to_stock: { type: 'boolean' },
    },
    required: ['sale_item_id', 'amount'],
  },
  RefundCreate: {
    type: 'object',
    properties: {
      sale_id: { type: 'string', format: 'uuid' },
      kind: { type: 'integer', enum: [1, 2] },
      payment_method_id: { type: 'string', format: 'uuid' },
      external_reference: { type: ['string', 'null'] },
      reason: { type: 'string' },
      items: { type: 'array', items: { $ref: '#/components/schemas/RefundItemCreate' } },
      amount: { type: 'integer' },
    },
    required: ['sale_id', 'kind', 'payment_method_id', 'reason'],
  },
  RefundItem: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      sale_item_id: { type: 'string', format: 'uuid' },
      line_type: { type: 'integer', enum: [1, 2, 3] },
      description_mm: { type: 'string' },
      description_en: { type: ['string', 'null'] },
      performed_by: {
        oneOf: [
          {
            type: 'object',
            properties: {
              id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
      quantity: { type: 'integer' },
      amount: { type: 'integer' },
    },
    required: ['id', 'sale_item_id', 'line_type', 'description_mm', 'quantity', 'amount'],
  },
  Refund: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      sale_id: { type: 'string', format: 'uuid' },
      original_receipt_number: { type: 'string' },
      branch_id: { type: 'string', format: 'uuid' },
      kind: { type: 'integer', enum: [1, 2] },
      payment_method: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          code: { type: 'string' },
          name_mm: { type: 'string' },
          name_en: { type: ['string', 'null'] },
          kind: { type: 'integer', enum: [1, 2, 3, 4] },
        },
        required: ['id', 'code', 'name_mm', 'kind'],
      },
      amount: { type: 'integer' },
      external_reference: { type: ['string', 'null'] },
      reason: { type: 'string' },
      refund_receipt_number: { type: 'string' },
      business_date: { type: 'string', format: 'date' },
      refunded_at: { type: 'string', format: 'date-time' },
      refunded_by: {
        type: 'object',
        properties: {
          user_id: { type: 'string', format: 'uuid' },
          display_name: { type: 'string' },
        },
        required: ['user_id', 'display_name'],
      },
      automatic_change: { type: 'boolean' },
      items: { type: 'array', items: { $ref: '#/components/schemas/RefundItem' } },
      warnings: { type: 'array', items: { $ref: '#/components/schemas/Warning' } },
      created_at: { type: 'string', format: 'date-time' },
    },
    required: [
      'id',
      'sale_id',
      'original_receipt_number',
      'branch_id',
      'kind',
      'payment_method',
      'amount',
      'reason',
      'refund_receipt_number',
      'business_date',
      'refunded_at',
      'refunded_by',
      'automatic_change',
      'items',
      'created_at',
    ],
  },
  RefundListItem: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      sale_id: { type: 'string', format: 'uuid' },
      original_receipt_number: { type: 'string' },
      branch_id: { type: 'string', format: 'uuid' },
      kind: { type: 'integer', enum: [1, 2] },
      payment_method: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          code: { type: 'string' },
          name_mm: { type: 'string' },
          name_en: { type: ['string', 'null'] },
          kind: { type: 'integer', enum: [1, 2, 3, 4] },
        },
        required: ['id', 'code', 'name_mm', 'kind'],
      },
      amount: { type: 'integer' },
      refund_receipt_number: { type: 'string' },
      business_date: { type: 'string', format: 'date' },
      refunded_at: { type: 'string', format: 'date-time' },
      refunded_by: {
        type: 'object',
        properties: {
          user_id: { type: 'string', format: 'uuid' },
          display_name: { type: 'string' },
        },
        required: ['user_id', 'display_name'],
      },
      automatic_change: { type: 'boolean' },
    },
    required: [
      'id',
      'sale_id',
      'branch_id',
      'kind',
      'amount',
      'refund_receipt_number',
      'business_date',
      'refunded_at',
    ],
  },
  SaleActions: {
    type: 'object',
    properties: {
      edit_lines: { type: 'boolean' },
      take_payment: { type: 'boolean' },
      finish: { type: 'boolean' },
      finish_needs_reason: { type: 'boolean' },
      override_price: { type: 'boolean' },
      mark_incomplete: { type: 'boolean' },
      request_discount: { type: 'boolean' },
      refund: { type: 'boolean' },
      adjust: { type: 'boolean' },
    },
  },
  // One shared Warning for every part (owner, 26/Nov/2026, point-sdd #40 comment 7181866383 item 4):
  // Part 4's copy gains Part 1's optional `items` in the next consolidation; it is written here ahead.
  Warning: {
    type: 'object',
    properties: {
      code: { type: 'string' },
      params: { type: 'object', additionalProperties: true },
      items: { type: 'array', items: { type: 'object', additionalProperties: true } },
    },
    required: ['code'],
  },
  SaleDiscount: {
    type: 'object',
    properties: {
      source: { type: 'string', enum: ['code', 'request'] },
      discount_code_id: { type: ['string', 'null'], format: 'uuid' },
      code: { type: ['string', 'null'] },
      code_name_mm: { type: ['string', 'null'] },
      code_name_en: { type: ['string', 'null'] },
      discount_request_id: { type: ['string', 'null'], format: 'uuid' },
      discount_type: { type: 'integer', enum: [1, 2] },
      discount_percent: { type: ['integer', 'null'] },
      discount_value_amount: { type: ['integer', 'null'] },
      eligible_amount: { type: 'integer' },
      rounded_to_amount: { type: 'integer' },
    },
    required: ['source', 'discount_type', 'eligible_amount'],
  },
  DiscountRequest: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      sale_id: { type: 'string', format: 'uuid' },
      branch_id: { type: 'string', format: 'uuid' },
      requested_by: {
        type: 'object',
        properties: {
          user_id: { type: 'string', format: 'uuid' },
          display_name: { type: 'string' },
        },
        required: ['user_id', 'display_name'],
      },
      requested_at: { type: 'string', format: 'date-time' },
      discount_type: { type: 'integer', enum: [1, 2] },
      discount_percent: { type: ['integer', 'null'] },
      discount_amount: { type: ['integer', 'null'] },
      reason: { type: 'string' },
      status: { type: 'integer', enum: [0, 1, 2, 3] },
      decided_by: {
        oneOf: [
          {
            type: 'object',
            properties: {
              user_id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['user_id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
      decided_at: { type: ['string', 'null'], format: 'date-time' },
      decision_note: { type: ['string', 'null'] },
      applied: { type: 'boolean' },
      sale_summary: {
        type: 'object',
        properties: {
          performed_by: {
            oneOf: [
              {
                type: 'object',
                properties: {
                  id: { type: 'string', format: 'uuid' },
                  display_name: { type: 'string' },
                },
                required: ['id', 'display_name'],
              },
              { type: 'null' },
            ],
          },
          items_label_mm: { type: 'string' },
          items_label_en: { type: ['string', 'null'] },
          subtotal_amount: { type: 'integer' },
          eligible_amount: { type: 'integer' },
          resulting_discount_amount: { type: 'integer' },
          resulting_total_amount: { type: 'integer' },
          sale_status: { type: 'integer', enum: [0, 1, 2] },
        },
        required: [
          'subtotal_amount',
          'eligible_amount',
          'resulting_discount_amount',
          'resulting_total_amount',
          'sale_status',
        ],
      },
      updated_at: { type: 'string', format: 'date-time' },
    },
    required: [
      'id',
      'sale_id',
      'branch_id',
      'requested_by',
      'requested_at',
      'discount_type',
      'reason',
      'status',
      'applied',
      'sale_summary',
      'updated_at',
    ],
  },
  SaleAdjustment: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      sale_id: { type: 'string', format: 'uuid' },
      adjustment_type: { type: 'integer', enum: [1, 2, 3, 9] },
      payment_id: { type: ['string', 'null'], format: 'uuid' },
      sale_item_id: { type: ['string', 'null'], format: 'uuid' },
      new_payment_method: {
        oneOf: [
          {
            type: 'object',
            properties: {
              id: { type: 'string', format: 'uuid' },
              code: { type: 'string' },
              name_mm: { type: 'string' },
              name_en: { type: ['string', 'null'] },
              kind: { type: 'integer', enum: [1, 2, 3, 4] },
            },
            required: ['id', 'code', 'name_mm', 'kind'],
          },
          { type: 'null' },
        ],
      },
      new_employee: {
        oneOf: [
          {
            type: 'object',
            properties: {
              id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
      reason: { type: 'string' },
      difference_sale_id: { type: ['string', 'null'], format: 'uuid' },
      adjusted_by: {
        type: 'object',
        properties: {
          user_id: { type: 'string', format: 'uuid' },
          display_name: { type: 'string' },
        },
        required: ['user_id', 'display_name'],
      },
      adjusted_at: { type: 'string', format: 'date-time' },
    },
    required: ['id', 'sale_id', 'adjustment_type', 'reason', 'adjusted_by', 'adjusted_at'],
  },
  CommissionEstimate: {
    type: 'object',
    properties: {
      estimate_amount: { type: 'integer' },
      base_amount: { type: 'integer' },
      month_to_date_base_amount: { type: 'integer' },
      note: { type: 'string', enum: ['final_at_month_end'] },
    },
    required: ['estimate_amount', 'base_amount', 'month_to_date_base_amount', 'note'],
  },
  Sale: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      branch_id: { type: 'string', format: 'uuid' },
      visit_id: { type: ['string', 'null'], format: 'uuid' },
      kind: { type: 'string', enum: ['service', 'product_only', 'difference'] },
      status: { type: 'integer', enum: [0, 1, 2] },
      customer: {
        oneOf: [
          {
            type: 'object',
            properties: {
              id: { type: 'string', format: 'uuid' },
              name: { type: 'string' },
              phone: { type: 'string' },
            },
            required: ['id', 'name', 'phone'],
          },
          { type: 'null' },
        ],
      },
      items: { type: 'array', items: { $ref: '#/components/schemas/SaleItem' } },
      subtotal_amount: { type: 'integer' },
      discount_amount: { type: 'integer' },
      discount: { oneOf: [{ $ref: '#/components/schemas/SaleDiscount' }, { type: 'null' }] },
      pending_discount_request: {
        oneOf: [{ $ref: '#/components/schemas/DiscountRequest' }, { type: 'null' }],
      },
      service_charge_rate: { type: 'number' },
      service_charge_amount: { type: 'integer' },
      tax_rate: { type: 'number' },
      tax_amount: { type: 'integer' },
      total_amount: { type: 'integer' },
      paid_amount: { type: 'integer' },
      remaining_amount: { type: 'integer' },
      change_due_amount: { type: 'integer' },
      payments: { type: 'array', items: { $ref: '#/components/schemas/Payment' } },
      receipt_number: { type: ['string', 'null'] },
      business_date: { type: ['string', 'null'], format: 'date' },
      finished_at: { type: ['string', 'null'], format: 'date-time' },
      finished_by: {
        oneOf: [
          {
            type: 'object',
            properties: {
              user_id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['user_id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
      cancelled_at: { type: ['string', 'null'], format: 'date-time' },
      refunds: { type: 'array', items: { $ref: '#/components/schemas/RefundSummary' } },
      refunded_amount: { type: 'integer' },
      adjustments: { type: 'array', items: { $ref: '#/components/schemas/SaleAdjustment' } },
      commission_estimate: {
        oneOf: [{ $ref: '#/components/schemas/CommissionEstimate' }, { type: 'null' }],
      },
      difference_of: {
        oneOf: [
          {
            type: 'object',
            properties: {
              sale_id: { type: 'string', format: 'uuid' },
              sale_item_id: { type: 'string', format: 'uuid' },
              receipt_number: { type: 'string' },
            },
            required: ['sale_id', 'sale_item_id', 'receipt_number'],
          },
          { type: 'null' },
        ],
      },
      actions: { $ref: '#/components/schemas/SaleActions' },
      warnings: { type: 'array', items: { $ref: '#/components/schemas/Warning' } },
      created_at: { type: 'string', format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
    },
    required: [
      'id',
      'branch_id',
      'kind',
      'status',
      'items',
      'subtotal_amount',
      'discount_amount',
      'service_charge_rate',
      'service_charge_amount',
      'tax_rate',
      'tax_amount',
      'total_amount',
      'paid_amount',
      'remaining_amount',
      'change_due_amount',
      'payments',
      'refunds',
      'refunded_amount',
      'adjustments',
      'actions',
      'warnings',
      'created_at',
      'updated_at',
    ],
  },
  Visit: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      branch_id: { type: 'string', format: 'uuid' },
      booking_id: { type: ['string', 'null'], format: 'uuid' },
      status: { type: 'integer', enum: [0, 1, 2, 3] },
      performed_by: {
        type: 'object',
        properties: { id: { type: 'string', format: 'uuid' }, display_name: { type: 'string' } },
        required: ['id', 'display_name'],
      },
      booked_employee: {
        oneOf: [
          {
            type: 'object',
            properties: {
              id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
      performer_change_reason: { type: ['string', 'null'] },
      proxy_reason: { type: ['integer', 'null'], enum: [1, 2, null] },
      started_by: {
        type: 'object',
        properties: {
          user_id: { type: 'string', format: 'uuid' },
          display_name: { type: 'string' },
        },
        required: ['user_id', 'display_name'],
      },
      location_type: { type: 'integer', enum: [1, 2] },
      home_address: { type: ['string', 'null'] },
      started_at: { type: 'string', format: 'date-time' },
      completed_at: { type: ['string', 'null'], format: 'date-time' },
      completed_by: {
        oneOf: [
          {
            type: 'object',
            properties: {
              user_id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['user_id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
      finished_at: { type: ['string', 'null'], format: 'date-time' },
      incomplete_at: { type: ['string', 'null'], format: 'date-time' },
      incomplete_by: {
        oneOf: [
          {
            type: 'object',
            properties: {
              user_id: { type: 'string', format: 'uuid' },
              display_name: { type: 'string' },
            },
            required: ['user_id', 'display_name'],
          },
          { type: 'null' },
        ],
      },
      incomplete_reason: { type: ['string', 'null'] },
      is_late_entry: { type: 'boolean' },
      late_entry_reason: { type: ['integer', 'null'], enum: [1, 2, 3, 4, 9, null] },
      late_entry_note: { type: ['string', 'null'] },
      business_date: { type: 'string', format: 'date' },
      recorded_at: { type: 'string', format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
      sale: { $ref: '#/components/schemas/Sale' },
      warnings: { type: 'array', items: { $ref: '#/components/schemas/Warning' } },
    },
    required: [
      'id',
      'branch_id',
      'status',
      'performed_by',
      'started_by',
      'location_type',
      'started_at',
      'is_late_entry',
      'business_date',
      'recorded_at',
      'updated_at',
      'sale',
      'warnings',
    ],
  },
  ReceiptLine: {
    type: 'object',
    properties: {
      description_en: { type: ['string', 'null'] },
      description_mm: { type: 'string' },
      option: { type: ['string', 'null'] },
      performer: { type: ['string', 'null'] },
      quantity: { type: 'integer' },
      unit_price_amount: { type: 'integer' },
      amount: { type: 'integer' },
    },
    required: ['description_en', 'description_mm', 'quantity', 'unit_price_amount', 'amount'],
  },
  ReceiptView: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['sale', 'refund'] },
      number: { type: 'string' },
      original_number: { type: ['string', 'null'] },
      issued_at: { type: 'string', format: 'date-time' },
      branch: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          address: { type: ['string', 'null'] },
          phone: { type: ['string', 'null'] },
          logo_url: { type: ['string', 'null'] },
        },
        required: ['name'],
      },
      barbers: { type: 'array', items: { type: 'string' } },
      customer_name: { type: ['string', 'null'] },
      customer_phone_masked: { type: ['string', 'null'] },
      lines: { type: 'array', items: { $ref: '#/components/schemas/ReceiptLine' } },
      subtotal_amount: { type: 'integer' },
      discount_label: { type: ['string', 'null'] },
      discount_amount: { type: 'integer' },
      service_charge_amount: { type: ['integer', 'null'] },
      tax_amount: { type: ['integer', 'null'] },
      total_amount: { type: 'integer' },
      payments: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            method: { type: 'string' },
            amount: { type: 'integer' },
            reference: { type: ['string', 'null'] },
          },
          required: ['method', 'amount'],
        },
      },
      change_returned: {
        oneOf: [
          {
            type: 'object',
            properties: { amount: { type: 'integer' }, refund_receipt_number: { type: 'string' } },
            required: ['amount', 'refund_receipt_number'],
          },
          { type: 'null' },
        ],
      },
      footer: {
        type: 'object',
        properties: {
          opening_hours: { type: ['string', 'null'] },
          thank_you: { type: ['string', 'null'] },
        },
      },
      pdf_attachment_id: { type: ['string', 'null'], format: 'uuid' },
      png_attachment_id: { type: ['string', 'null'], format: 'uuid' },
      rendered_at: { type: ['string', 'null'], format: 'date-time' },
    },
    required: [
      'kind',
      'number',
      'issued_at',
      'branch',
      'barbers',
      'lines',
      'subtotal_amount',
      'discount_amount',
      'total_amount',
      'payments',
    ],
  },
  // add-visit-manager-override task 1.2 — P4.VIS.01 (OpenAPI Part 4 `VisitListItem`).
  VisitListItem: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      branch_id: { type: 'string', format: 'uuid' },
      business_date: { type: 'string', format: 'date' },
      status: { type: 'integer', enum: [0, 1, 2, 3] },
      performed_by: {
        type: 'object',
        properties: { id: { type: 'string', format: 'uuid' }, display_name: { type: 'string' } },
        required: ['id', 'display_name'],
      },
      started_by: {
        type: 'object',
        properties: {
          user_id: { type: 'string', format: 'uuid' },
          display_name: { type: 'string' },
        },
        required: ['user_id', 'display_name'],
      },
      booking_id: { type: ['string', 'null'], format: 'uuid' },
      customer_name: { type: ['string', 'null'] },
      services_label_mm: { type: ['string', 'null'] },
      services_label_en: { type: ['string', 'null'] },
      started_at: { type: 'string', format: 'date-time' },
      completed_at: { type: ['string', 'null'], format: 'date-time' },
      finished_at: { type: ['string', 'null'], format: 'date-time' },
      sale_id: { type: 'string', format: 'uuid' },
      sale_status: { type: 'integer', enum: [0, 1, 2] },
      total_amount: { type: 'integer', minimum: 0 },
      receipt_number: { type: ['string', 'null'] },
      is_late_entry: { type: 'boolean' },
      proxy_reason: { type: ['integer', 'null'], enum: [1, 2, null] },
      location_type: { type: 'integer', enum: [1, 2] },
    },
    required: [
      'id',
      'branch_id',
      'business_date',
      'status',
      'performed_by',
      'started_by',
      'started_at',
      'sale_id',
      'sale_status',
      'total_amount',
      'is_late_entry',
      'location_type',
    ],
  },
  // add-receipts-list-lookup task 1.2 — P4.RCP.04 / P4.RCP.03 (OpenAPI Part 4 `ReceiptListItem` / `ReceiptLookup`).
  ReceiptListItem: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['sale', 'refund'] },
      number: { type: 'string' },
      sale_id: { type: 'string', format: 'uuid' },
      refund_id: { type: ['string', 'null'], format: 'uuid' },
      issued_at: { type: 'string', format: 'date-time' },
      barbers: { type: 'array', items: { type: 'string' } },
    },
    required: ['kind', 'number', 'sale_id', 'issued_at', 'barbers'],
  },
  ReceiptLookup: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['sale', 'refund'] },
      sale_id: { type: 'string', format: 'uuid' },
      refund_id: { type: ['string', 'null'], format: 'uuid' },
      number: { type: 'string' },
      branch_id: { type: 'string', format: 'uuid' },
    },
    required: ['kind', 'sale_id', 'number', 'branch_id'],
  },
  RequestLookup: {
    type: 'object',
    properties: {
      client_request_id: { type: 'string', format: 'uuid' },
      resource_type: {
        type: 'string',
        enum: ['visit', 'sale', 'payment', 'refund', 'stock_movement'],
      },
      id: { type: 'string', format: 'uuid' },
      sale_id: { type: ['string', 'null'], format: 'uuid' },
      visit_id: { type: ['string', 'null'], format: 'uuid' },
    },
    required: ['client_request_id', 'resource_type', 'id'],
  },
  // add-sale-adjustments task 1.5 — the request bodies of P4.ADJ.01, P4.SAL.12, P4.SAL.13 and P4.PAY.07,
  // copied from part4-visits-sales-payments.yaml: `AdjustmentCreate`, `CustomerCorrectionRequest`,
  // `DifferenceSaleRequest` and the inline body of `paymentReferenceCorrect` (named here
  // `PaymentReferenceCorrectRequest`).
  AdjustmentCreate: {
    type: 'object',
    required: ['adjustment_type', 'reason'],
    properties: {
      adjustment_type: { type: 'integer', enum: [1, 2, 3, 9] },
      payment_id: { type: ['string', 'null'], format: 'uuid' },
      sale_item_id: { type: ['string', 'null'], format: 'uuid' },
      new_payment_method_id: { type: ['string', 'null'], format: 'uuid' },
      new_employee_id: { type: ['string', 'null'], format: 'uuid' },
      external_reference: { type: ['string', 'null'] },
      reason: { type: 'string' },
    },
  },
  CustomerCorrectionRequest: {
    type: 'object',
    required: ['phone', 'reason'],
    properties: {
      phone: { type: ['string', 'null'] },
      name: { type: ['string', 'null'] },
      reason: { type: 'string' },
    },
  },
  DifferenceSaleRequest: {
    type: 'object',
    required: ['sale_item_id', 'amount', 'reason'],
    properties: {
      sale_item_id: { type: 'string', format: 'uuid' },
      amount: { type: 'integer' },
      reason: { type: 'string' },
    },
  },
  PaymentReferenceCorrectRequest: {
    type: 'object',
    required: ['external_reference', 'reason'],
    properties: { external_reference: { type: 'string' }, reason: { type: 'string' } },
  },
};

// add-leave-types task 1.6 — the leave-type schemas and the four P2.LVT operations, copied on 18/Nov/2026
// from point-sdd docs/api/openapi/part2-catalogue-scheduling.yaml v1.6.0 (owner LT1 recorded in
// `LeaveTypeCreate.sort_order` — a description only, no schema change). Members, types, formats, enums
// and required lists; for the paths the operation id, the parameters, the body and the answer.
const uuid = { type: 'string', format: 'uuid' };
const dateTime = { type: 'string', format: 'date-time' };
const leaveTypeName = { type: 'string' };
const leaveTypeNameEn = { type: ['string', 'null'] };

export const LEAVE_TYPE_SCHEMAS: Record<string, Record<string, unknown>> = {
  LeaveType: {
    type: 'object',
    required: ['id', 'name_mm', 'name_en', 'is_paid', 'sort_order', 'status', 'updated_at'],
    properties: {
      id: uuid,
      name_mm: leaveTypeName,
      name_en: leaveTypeNameEn,
      is_paid: { type: 'boolean' },
      sort_order: { type: 'integer' },
      status: { type: 'integer', enum: [0, 1] },
      archived_at: { type: ['string', 'null'], format: 'date-time' },
      updated_at: dateTime,
    },
  },
  LeaveTypeCreate: {
    type: 'object',
    required: ['name_mm', 'is_paid'],
    properties: {
      name_mm: leaveTypeName,
      name_en: leaveTypeNameEn,
      is_paid: { type: 'boolean' },
      sort_order: { type: 'integer' },
    },
  },
  LeaveTypeUpdate: {
    type: 'object',
    required: ['expected_updated_at'],
    properties: {
      name_mm: leaveTypeName,
      name_en: leaveTypeNameEn,
      is_paid: { type: 'boolean' },
      status: { type: 'integer', enum: [0, 1] },
      sort_order: { type: 'integer' },
      expected_updated_at: dateTime,
    },
  },
};

/** `<method> <path>` → operation id, parameter names in order, request body and success answer. */
export const LEAVE_TYPE_OPERATIONS: Record<
  string,
  { operationId: string; parameters: string[]; body?: string; status: string; answer?: string }
> = {
  'get /leave-types': {
    operationId: 'leaveTypeList',
    parameters: ['status', 'include_archived'],
    status: '200',
  },
  'post /leave-types': {
    operationId: 'leaveTypeCreate',
    parameters: ['X-Requested-With'],
    body: 'LeaveTypeCreate',
    status: '201',
    answer: 'LeaveType',
  },
  'patch /leave-types/{id}': {
    operationId: 'leaveTypeUpdate',
    parameters: ['X-Requested-With', 'id'],
    body: 'LeaveTypeUpdate',
    status: '200',
    answer: 'LeaveType',
  },
  'post /leave-types/{id}/archive': {
    operationId: 'leaveTypeArchive',
    parameters: ['X-Requested-With', 'id'],
    status: '200',
    answer: 'LeaveType',
  },
};

// add-discount-codes task 2.13 — the discount-code schemas and the nine P4 operations, copied on 30/Nov/2026
// from point-sdd docs/api/openapi/part4-visits-sales-payments.yaml (DiscountCode, DiscountCodeCreate,
// DiscountCodeUpdate, AvailableCode and the sale body of saleDiscountCodeApply). Members, types, formats,
// enums and required lists; for the paths the operation id, the parameters, the body and the answer.
const nullable = (type: string, format?: string) => ({
  type: [type, 'null'],
  ...(format === undefined ? {} : { format }),
});
const typeCode = { type: 'integer', enum: [1, 2] };
const statusCode = { type: 'integer', enum: [0, 1] };
const codeMembers = {
  code: { type: 'string' },
  name_mm: { type: 'string' },
  name_en: nullable('string'),
  discount_type: typeCode,
  discount_percent: nullable('integer'),
  discount_amount: nullable('integer'),
  is_public: { type: 'boolean' },
  once_per_customer: { type: 'boolean' },
  max_uses: nullable('integer'),
  scope_type: typeCode,
  branch_ids: { type: 'array', items: uuid },
  valid_from: nullable('string', 'date'),
  valid_to: nullable('string', 'date'),
  status: statusCode,
};

export const DISCOUNT_CODE_SCHEMAS: Record<string, Record<string, unknown>> = {
  DiscountCode: {
    type: 'object',
    required: [
      'id',
      'code',
      'name_mm',
      'discount_type',
      'is_public',
      'once_per_customer',
      'used_count',
      'scope_type',
      'branch_ids',
      'status',
      'created_at',
      'updated_at',
    ],
    properties: {
      id: uuid,
      ...codeMembers,
      used_count: { type: 'integer' },
      archived_at: nullable('string', 'date-time'),
      created_by: {
        type: 'object',
        required: ['user_id', 'display_name'],
        properties: { user_id: uuid, display_name: { type: 'string' } },
      },
      created_at: dateTime,
      updated_at: dateTime,
    },
  },
  DiscountCodeCreate: {
    type: 'object',
    required: ['code', 'name_mm', 'discount_type', 'scope_type'],
    properties: codeMembers,
  },
  DiscountCodeUpdate: {
    type: 'object',
    required: ['expected_updated_at'],
    properties: { ...codeMembers, expected_updated_at: dateTime },
  },
  AvailableCode: {
    type: 'object',
    required: ['id', 'code', 'name_mm', 'discount_type', 'once_per_customer'],
    properties: {
      id: uuid,
      code: { type: 'string' },
      name_mm: { type: 'string' },
      name_en: nullable('string'),
      discount_type: typeCode,
      discount_percent: nullable('integer'),
      discount_amount: nullable('integer'),
      once_per_customer: { type: 'boolean' },
      valid_to: nullable('string', 'date'),
    },
  },
  ApplyDiscountCode: {
    type: 'object',
    required: ['code'],
    properties: { code: { type: 'string' } },
  },
};

export const DISCOUNT_CODE_OPERATIONS: Record<
  string,
  { operationId: string; parameters: string[]; body?: string; status: string; answer?: string }
> = {
  'get /discount-codes': {
    operationId: 'discountCodeList',
    parameters: ['status', 'include_archived', 'is_public', 'branch_id', 'q', 'cursor', 'limit'],
    status: '200',
  },
  'post /discount-codes': {
    operationId: 'discountCodeCreate',
    parameters: ['X-Requested-With'],
    body: 'DiscountCodeCreate',
    status: '201',
    answer: 'DiscountCode',
  },
  'get /discount-codes/available': {
    operationId: 'discountCodeAvailable',
    parameters: ['branch_id', 'date'],
    status: '200',
  },
  'get /discount-codes/{id}': {
    operationId: 'discountCodeGet',
    parameters: ['id'],
    status: '200',
    answer: 'DiscountCode',
  },
  'patch /discount-codes/{id}': {
    operationId: 'discountCodeUpdate',
    parameters: ['id', 'X-Requested-With'],
    body: 'DiscountCodeUpdate',
    status: '200',
    answer: 'DiscountCode',
  },
  'post /discount-codes/{id}/archive': {
    operationId: 'discountCodeArchive',
    parameters: ['id', 'X-Requested-With'],
    status: '200',
    answer: 'DiscountCode',
  },
  'post /discount-codes/{id}/restore': {
    operationId: 'discountCodeRestore',
    parameters: ['id', 'X-Requested-With'],
    status: '200',
    answer: 'DiscountCode',
  },
  'post /sales/{id}/discount-code': {
    operationId: 'saleDiscountCodeApply',
    parameters: ['id', 'X-Requested-With'],
    body: 'ApplyDiscountCode',
    status: '200',
    answer: 'Sale',
  },
  'delete /sales/{id}/discount-code': {
    operationId: 'saleDiscountCodeRemove',
    parameters: ['id', 'X-Requested-With'],
    status: '200',
    answer: 'Sale',
  },
};

// add-price-override task 1.2 — P4.SAL.07 as OpenAPI Part 4 writes it (`PriceOverrideRequest`, `saleItemPriceOverride`).
export const PRICE_OVERRIDE_SCHEMAS: Record<string, Record<string, unknown>> = {
  PriceOverrideRequest: {
    type: 'object',
    required: ['unit_price_amount'],
    properties: { unit_price_amount: { type: 'integer' }, reason: nullable('string') },
  },
};

export const PRICE_OVERRIDE_OPERATIONS: Record<
  string,
  { operationId: string; parameters: string[]; body?: string; status: string; answer?: string }
> = {
  'post /sales/{id}/items/{item_id}/price': {
    operationId: 'saleItemPriceOverride',
    parameters: ['id', 'item_id', 'X-Requested-With'],
    body: 'PriceOverrideRequest',
    status: '200',
    answer: 'Sale',
  },
};
