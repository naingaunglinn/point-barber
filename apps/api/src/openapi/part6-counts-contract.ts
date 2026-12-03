// The count schemas and operations of add-stock-counts as OpenAPI Part 6 1.2.0 writes them — copied on 02/Dec/2026
// from point-sdd docs/api/openapi/part6-inventory.yaml (components.schemas `CountCreate`, `CountItemsUpdate`,
// `CountItemAdd`, `StockCount`, `StockCountWithWarnings`, `StockCountListItem`, `CountReview`, with `CountItem` and
// the product reference inlined). CI does not check out point-sdd, so the copy lives here, as for Parts 2 – 5 and
// the transfers. Only the members, types, formats, enums and required lists are kept.

const uuid = { type: 'string', format: 'uuid' };
const dateTime = { type: 'string', format: 'date-time' };
const nullable = (schema: Record<string, unknown>) => ({ ...schema, type: [schema.type, 'null'] });
const status = { type: 'integer', enum: [0, 1, 2] };
const userRef = {
  type: 'object',
  required: ['user_id', 'display_name'],
  properties: { user_id: uuid, display_name: { type: 'string' } },
};
const product = {
  type: 'object',
  required: ['id', 'name_mm', 'is_sellable'],
  properties: {
    id: uuid,
    name_mm: { type: 'string' },
    name_en: nullable({ type: 'string' }),
    sku: nullable({ type: 'string' }),
    is_sellable: { type: 'boolean' },
    category_id: uuid,
  },
};
const reason = {
  oneOf: [
    {
      type: 'object',
      required: ['id', 'name_mm'],
      properties: { id: uuid, name_mm: { type: 'string' }, name_en: nullable({ type: 'string' }) },
    },
    { type: 'null' },
  ],
};
const progress = {
  type: 'object',
  required: ['counted', 'total'],
  properties: { counted: { type: 'integer' }, total: { type: 'integer' } },
};
const item = {
  type: 'object',
  required: ['id', 'product', 'counted_quantity', 'expected_quantity', 'difference_quantity'],
  properties: {
    id: uuid,
    product,
    counted_quantity: nullable({ type: 'integer' }),
    expected_quantity: nullable({ type: 'integer' }),
    difference_quantity: nullable({ type: 'integer' }),
    adjustment_reason: reason,
    note: nullable({ type: 'string' }),
    updated_at: dateTime,
  },
};
const stockCount = {
  type: 'object',
  required: [
    'id',
    'branch_id',
    'status',
    'started_at',
    'started_by',
    'progress',
    'items',
    'updated_at',
  ],
  properties: {
    id: uuid,
    branch_id: uuid,
    status,
    category_ids: { type: 'array', items: uuid },
    started_at: dateTime,
    started_by: userRef,
    posted_at: nullable(dateTime),
    posted_by: { oneOf: [userRef, { type: 'null' }] },
    cancelled_at: nullable(dateTime),
    notes: nullable({ type: 'string' }),
    progress,
    items: { type: 'array', items: item },
    updated_at: dateTime,
  },
};
const reviewItem = {
  type: 'object',
  required: ['item_id', 'product', 'expected_quantity', 'counted_quantity', 'difference_quantity'],
  properties: {
    item_id: uuid,
    product,
    expected_quantity: { type: 'integer' },
    counted_quantity: nullable({ type: 'integer' }),
    difference_quantity: nullable({ type: 'integer' }),
    adjustment_reason: reason,
    note: nullable({ type: 'string' }),
    last_unit_cost_amount: nullable({ type: 'integer' }),
  },
};

export const COUNT_SCHEMAS: Record<string, Record<string, unknown>> = {
  CountCreate: {
    type: 'object',
    required: ['branch_id'],
    properties: {
      branch_id: uuid,
      category_ids: { type: 'array', items: uuid },
      notes: nullable({ type: 'string' }),
    },
  },
  CountItemsUpdate: {
    type: 'object',
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          required: ['item_id', 'counted_quantity'],
          properties: {
            item_id: uuid,
            counted_quantity: nullable({ type: 'integer' }),
            adjustment_reason_id: nullable(uuid),
            note: nullable({ type: 'string' }),
          },
        },
      },
    },
  },
  CountItemAdd: {
    type: 'object',
    required: ['product_id'],
    properties: { product_id: uuid, counted_quantity: nullable({ type: 'integer' }) },
  },
  StockCount: stockCount,
  // The contract writes `allOf: [StockCount, { warnings }]`; the generated schema is the one flat object.
  StockCountWithWarnings: {
    ...stockCount,
    required: [...stockCount.required, 'warnings'],
    properties: {
      ...stockCount.properties,
      warnings: { type: 'array', items: { type: 'object' } },
    },
  },
  StockCountListItem: {
    type: 'object',
    required: ['id', 'branch_id', 'status', 'started_at', 'started_by', 'progress'],
    properties: {
      id: uuid,
      branch_id: uuid,
      status,
      started_at: dateTime,
      started_by: userRef,
      posted_at: nullable(dateTime),
      progress,
      different_count: nullable({ type: 'integer' }),
    },
  },
  CountReview: {
    type: 'object',
    required: ['count_id', 'status', 'items', 'summary'],
    properties: {
      count_id: uuid,
      status,
      items: { type: 'array', items: reviewItem },
      summary: {
        type: 'object',
        required: ['total', 'counted', 'uncounted', 'different', 'short_quantity', 'over_quantity'],
        properties: {
          total: { type: 'integer' },
          counted: { type: 'integer' },
          uncounted: { type: 'integer' },
          different: { type: 'integer' },
          short_quantity: { type: 'integer' },
          over_quantity: { type: 'integer' },
          approx_cost_amount: nullable({ type: 'integer' }),
        },
      },
    },
  },
};

/** `<method> <path>` → operation id, parameter names in order, request body and success answer (P6.CNT.01 – 08). */
export const COUNT_OPERATIONS: Record<
  string,
  { operationId: string; parameters: string[]; body?: string; status: string; answer?: string }
> = {
  'get /stock-counts': {
    operationId: 'countList',
    parameters: ['branch_id', 'status', 'from', 'to', 'cursor', 'limit'],
    status: '200',
  },
  'post /stock-counts': {
    operationId: 'countStart',
    parameters: ['X-Requested-With'],
    body: 'CountCreate',
    status: '201',
    answer: 'StockCount',
  },
  'get /stock-counts/{id}': {
    operationId: 'countGet',
    parameters: ['id'],
    status: '200',
    answer: 'StockCount',
  },
  'patch /stock-counts/{id}/items': {
    operationId: 'countItemsUpdate',
    parameters: ['id', 'X-Requested-With'],
    body: 'CountItemsUpdate',
    status: '200',
    answer: 'StockCount',
  },
  'post /stock-counts/{id}/items': {
    operationId: 'countItemAdd',
    parameters: ['id', 'X-Requested-With'],
    body: 'CountItemAdd',
    status: '200',
    answer: 'StockCount',
  },
  'get /stock-counts/{id}/review': {
    operationId: 'countReview',
    parameters: ['id', 'filter'],
    status: '200',
    answer: 'CountReview',
  },
  'post /stock-counts/{id}/post': {
    operationId: 'countPost',
    parameters: ['id', 'X-Requested-With'],
    status: '200',
    answer: 'StockCountWithWarnings',
  },
  'post /stock-counts/{id}/cancel': {
    operationId: 'countCancel',
    parameters: ['id', 'X-Requested-With'],
    status: '200',
    answer: 'StockCount',
  },
};
