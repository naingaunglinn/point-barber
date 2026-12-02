// The transfer schemas and operations of add-stock-transfers as OpenAPI Part 6 1.2.0 writes them — copied on
// 02/Dec/2026 from point-sdd docs/api/openapi/part6-inventory.yaml (components.schemas `StockTransfer`,
// `StockTransferWithWarnings`, `TransferListItem`, `TransferCreate`, `TransferUpdate`, `TransferItemsReplace`,
// `TransferReceive`, with `TransferItem`, `TransferItemInput` and the product reference inlined). CI does not check
// out point-sdd, so the copy lives here, as for Parts 2 – 5. Only the members, types, formats, enums and required
// lists are kept.

const uuid = { type: 'string', format: 'uuid' };
const dateTime = { type: 'string', format: 'date-time' };
const nullable = (schema: Record<string, unknown>) => ({ ...schema, type: [schema.type, 'null'] });
const status = { type: 'integer', enum: [0, 1, 2, 3] };
const receiverType = { type: 'integer', enum: [1, 2] };
const employee = {
  type: 'object',
  required: ['id', 'display_name'],
  properties: { id: uuid, display_name: { type: 'string' } },
};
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
const item = {
  type: 'object',
  required: ['id', 'product', 'quantity_sent'],
  properties: {
    id: uuid,
    product,
    quantity_sent: { type: 'integer' },
    quantity_received: nullable({ type: 'integer' }),
    difference: nullable({ type: 'integer' }),
    difference_reason: nullable({ type: 'string' }),
    flag: { type: ['string', 'null'], enum: ['short', 'over', null] },
  },
};
const itemInput = {
  type: 'object',
  required: ['product_id', 'quantity_sent'],
  properties: {
    id: nullable(uuid),
    product_id: uuid,
    quantity_sent: { type: 'integer' },
  },
};
const stockTransfer = {
  type: 'object',
  required: [
    'id',
    'status',
    'from_branch_id',
    'to_branch_id',
    'receiver_type',
    'items',
    'totals',
    'created_by',
    'created_at',
    'can_receive',
    'actions',
    'updated_at',
  ],
  properties: {
    id: uuid,
    status,
    from_branch_id: uuid,
    to_branch_id: uuid,
    receiver_type: receiverType,
    receiver_employee: nullable(employee),
    notes: nullable({ type: 'string' }),
    items: { type: 'array', items: item },
    totals: {
      type: 'object',
      required: ['sent', 'short', 'over'],
      properties: {
        sent: { type: 'integer' },
        received: nullable({ type: 'integer' }),
        short: { type: 'integer' },
        over: { type: 'integer' },
      },
    },
    created_by: userRef,
    created_at: dateTime,
    sent_at: nullable(dateTime),
    sent_by: nullable(userRef),
    received_at: nullable(dateTime),
    received_by: nullable(userRef),
    cancelled_at: nullable(dateTime),
    can_receive: { type: 'boolean' },
    actions: {
      type: 'object',
      required: ['can_edit', 'can_send', 'can_cancel'],
      properties: {
        can_edit: { type: 'boolean' },
        can_send: { type: 'boolean' },
        can_cancel: { type: 'boolean' },
      },
    },
    updated_at: dateTime,
  },
};

export const TRANSFER_SCHEMAS: Record<string, Record<string, unknown>> = {
  StockTransfer: stockTransfer,
  StockTransferWithWarnings: {
    ...stockTransfer,
    required: [...stockTransfer.required, 'warnings'],
    properties: {
      ...stockTransfer.properties,
      warnings: {
        type: 'array',
        items: {
          type: 'object',
          required: ['code'],
          properties: {
            code: { type: 'string' },
            params: { type: 'object' },
            items: { type: 'array', items: { type: 'object' } },
          },
        },
      },
    },
  },
  TransferListItem: {
    type: 'object',
    required: [
      'id',
      'status',
      'from_branch_id',
      'to_branch_id',
      'receiver_type',
      'line_count',
      'quantity_sent',
      'flags',
      'created_at',
    ],
    properties: {
      id: uuid,
      status,
      from_branch_id: uuid,
      to_branch_id: uuid,
      receiver_type: receiverType,
      receiver_employee: nullable(employee),
      line_count: { type: 'integer' },
      quantity_sent: { type: 'integer' },
      quantity_received: nullable({ type: 'integer' }),
      flags: { type: 'array', items: { type: 'string', enum: ['short', 'over', 'in_transit'] } },
      created_at: dateTime,
      sent_at: nullable(dateTime),
      received_at: nullable(dateTime),
    },
  },
  TransferCreate: {
    type: 'object',
    required: ['from_branch_id', 'to_branch_id', 'receiver_type', 'items'],
    properties: {
      from_branch_id: uuid,
      to_branch_id: uuid,
      receiver_type: receiverType,
      receiver_employee_id: nullable(uuid),
      notes: nullable({ type: 'string' }),
      items: { type: 'array', items: itemInput },
    },
  },
  TransferUpdate: {
    type: 'object',
    required: ['expected_updated_at'],
    properties: {
      to_branch_id: uuid,
      receiver_type: receiverType,
      receiver_employee_id: nullable(uuid),
      notes: nullable({ type: 'string' }),
      expected_updated_at: dateTime,
    },
  },
  TransferItemsReplace: {
    type: 'object',
    required: ['items', 'expected_updated_at'],
    properties: { items: { type: 'array', items: itemInput }, expected_updated_at: dateTime },
  },
  TransferReceive: {
    type: 'object',
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          required: ['item_id', 'quantity_received'],
          properties: {
            item_id: uuid,
            quantity_received: { type: 'integer' },
            difference_reason: nullable({ type: 'string' }),
          },
        },
      },
    },
  },
};

/** `<method> <path>` → operation id, parameter names in order, request body and success answer (P6.TRF.01 – 09). */
export const TRANSFER_OPERATIONS: Record<
  string,
  { operationId: string; parameters: string[]; body?: string; status: string; answer?: string }
> = {
  'get /stock-transfers': {
    operationId: 'transferList',
    parameters: ['status', 'branch_id', 'direction', 'from', 'to', 'flag', 'cursor', 'limit'],
    status: '200',
  },
  'post /stock-transfers': {
    operationId: 'transferCreate',
    parameters: ['X-Requested-With'],
    body: 'TransferCreate',
    status: '201',
    answer: 'StockTransfer',
  },
  'get /me/stock-transfers': {
    operationId: 'myTransferList',
    parameters: ['status'],
    status: '200',
  },
  'get /stock-transfers/{id}': {
    operationId: 'transferGet',
    parameters: ['id'],
    status: '200',
    answer: 'StockTransfer',
  },
  'patch /stock-transfers/{id}': {
    operationId: 'transferUpdate',
    parameters: ['id', 'X-Requested-With'],
    body: 'TransferUpdate',
    status: '200',
    answer: 'StockTransfer',
  },
  'put /stock-transfers/{id}/items': {
    operationId: 'transferItemsReplace',
    parameters: ['id', 'X-Requested-With'],
    body: 'TransferItemsReplace',
    status: '200',
    answer: 'StockTransfer',
  },
  'post /stock-transfers/{id}/send': {
    operationId: 'transferSend',
    parameters: ['id', 'X-Requested-With'],
    status: '200',
    answer: 'StockTransferWithWarnings',
  },
  'post /stock-transfers/{id}/receive': {
    operationId: 'transferReceive',
    parameters: ['id', 'X-Requested-With'],
    body: 'TransferReceive',
    status: '200',
    answer: 'StockTransferWithWarnings',
  },
  'post /stock-transfers/{id}/cancel': {
    operationId: 'transferCancel',
    parameters: ['id', 'X-Requested-With'],
    status: '200',
    answer: 'StockTransfer',
  },
};
