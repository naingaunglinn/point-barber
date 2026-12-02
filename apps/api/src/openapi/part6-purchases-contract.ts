// The purchase schemas and operations of add-purchases as OpenAPI Part 6 1.2.0 writes them — copied on 02/Dec/2026
// from point-sdd docs/api/openapi/part6-inventory.yaml (components.schemas `Purchase`, `PurchaseListItem`,
// `PurchaseItemInput`, `PurchaseCreate`, `PurchaseUpdate`, `PurchaseItemsReplace`, `PurchasePost`, `SupplierPick`,
// with `PurchaseItem`, `PurchaseBranchTotal` and the product reference inlined). CI does not check out point-sdd,
// so the copy lives here, as for Parts 2 – 6. Only the members, types, formats, enums and required lists are kept.

const uuid = { type: 'string', format: 'uuid' };
const date = { type: 'string', format: 'date' };
const dateTime = { type: 'string', format: 'date-time' };
const nullable = (schema: Record<string, unknown>) => ({ ...schema, type: [schema.type, 'null'] });
const status = { type: 'integer', enum: [0, 1, 2] };
const userRef = {
  type: 'object',
  required: ['user_id', 'display_name'],
  properties: { user_id: uuid, display_name: { type: 'string' } },
};
const supplierPick = {
  type: 'object',
  required: ['id', 'name'],
  properties: { id: uuid, name: { type: 'string' } },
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
  required: ['id', 'branch_id', 'product', 'quantity', 'unit_cost_amount', 'line_total_amount'],
  properties: {
    id: uuid,
    branch_id: uuid,
    product,
    quantity: { type: 'integer' },
    unit_cost_amount: { type: 'integer' },
    line_total_amount: { type: 'integer' },
  },
};
const branchTotal = {
  type: 'object',
  required: ['branch_id', 'line_count', 'quantity', 'amount'],
  properties: {
    branch_id: uuid,
    line_count: { type: 'integer' },
    quantity: { type: 'integer' },
    amount: { type: 'integer' },
    expense_id: nullable(uuid),
  },
};
const itemInput = {
  type: 'object',
  required: ['branch_id', 'product_id', 'quantity', 'unit_cost_amount'],
  properties: {
    id: nullable(uuid),
    branch_id: uuid,
    product_id: uuid,
    quantity: { type: 'integer' },
    unit_cost_amount: { type: 'integer' },
  },
};

export const PURCHASE_SCHEMAS: Record<string, Record<string, unknown>> = {
  SupplierPick: supplierPick,
  PurchaseCreate: {
    type: 'object',
    required: ['purchased_at', 'items'],
    properties: {
      supplier_id: nullable(uuid),
      invoice_reference: nullable({ type: 'string' }),
      purchased_at: dateTime,
      notes: nullable({ type: 'string' }),
      items: { type: 'array', items: itemInput },
    },
  },
  PurchaseUpdate: {
    type: 'object',
    required: ['expected_updated_at'],
    properties: {
      supplier_id: nullable(uuid),
      invoice_reference: nullable({ type: 'string' }),
      purchased_at: dateTime,
      notes: nullable({ type: 'string' }),
      expected_updated_at: dateTime,
    },
  },
  PurchaseItemsReplace: {
    type: 'object',
    required: ['items', 'expected_updated_at'],
    properties: { items: { type: 'array', items: itemInput }, expected_updated_at: dateTime },
  },
  PurchasePost: {
    type: 'object',
    required: ['expected_total_amount', 'expected_updated_at'],
    properties: { expected_total_amount: { type: 'integer' }, expected_updated_at: dateTime },
  },
  Purchase: {
    type: 'object',
    required: [
      'id',
      'status',
      'purchased_at',
      'business_date',
      'items',
      'totals_by_branch',
      'other_branches',
      'partial_view',
      'created_by',
      'created_at',
      'actions',
      'warnings',
      'updated_at',
    ],
    properties: {
      id: uuid,
      status,
      supplier: nullable(supplierPick),
      invoice_reference: nullable({ type: 'string' }),
      purchased_at: dateTime,
      business_date: date,
      notes: nullable({ type: 'string' }),
      items: { type: 'array', items: item },
      totals_by_branch: { type: 'array', items: branchTotal },
      other_branches: {
        type: 'array',
        items: {
          type: 'object',
          required: ['branch_id', 'line_count'],
          properties: { branch_id: uuid, line_count: { type: 'integer' } },
        },
      },
      partial_view: { type: 'boolean' },
      total_amount: nullable({ type: 'integer' }),
      created_by: userRef,
      created_at: dateTime,
      post_requested: nullable({
        type: 'object',
        required: ['at', 'by'],
        properties: { at: dateTime, by: userRef },
      }),
      posted_at: nullable(dateTime),
      posted_by: nullable(userRef),
      cancelled_at: nullable(dateTime),
      actions: {
        type: 'object',
        required: ['can_edit', 'can_request_post', 'can_post', 'can_cancel'],
        properties: {
          can_edit: { type: 'boolean' },
          can_request_post: { type: 'boolean' },
          can_post: { type: 'boolean' },
          can_cancel: { type: 'boolean' },
        },
      },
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
      updated_at: dateTime,
    },
  },
  PurchaseListItem: {
    type: 'object',
    required: [
      'id',
      'status',
      'purchased_at',
      'business_date',
      'branch_ids',
      'line_count',
      'partial_view',
      'created_by',
    ],
    properties: {
      id: uuid,
      status,
      supplier: nullable(supplierPick),
      invoice_reference: nullable({ type: 'string' }),
      purchased_at: dateTime,
      business_date: date,
      branch_ids: { type: 'array', items: uuid },
      line_count: { type: 'integer' },
      total_amount: nullable({ type: 'integer' }),
      partial_view: { type: 'boolean' },
      created_by: userRef,
      post_requested_at: nullable(dateTime),
      posted_at: nullable(dateTime),
    },
  },
};

/** `<method> <path>` → operation id, parameter names in order, request body and success answer (P6.PUR.01 – 08, P6.SUP.02). */
export const PURCHASE_OPERATIONS: Record<
  string,
  { operationId: string; parameters: string[]; body?: string; status: string; answer?: string }
> = {
  'get /purchases': {
    operationId: 'purchaseList',
    parameters: [
      'status',
      'branch_id',
      'supplier_id',
      'from',
      'to',
      'q',
      'post_requested',
      'sort',
      'cursor',
      'limit',
    ],
    status: '200',
  },
  'post /purchases': {
    operationId: 'purchaseCreate',
    parameters: ['X-Requested-With'],
    body: 'PurchaseCreate',
    status: '201',
    answer: 'Purchase',
  },
  'get /purchases/{id}': {
    operationId: 'purchaseGet',
    parameters: ['id'],
    status: '200',
    answer: 'Purchase',
  },
  'patch /purchases/{id}': {
    operationId: 'purchaseUpdate',
    parameters: ['id', 'X-Requested-With'],
    body: 'PurchaseUpdate',
    status: '200',
    answer: 'Purchase',
  },
  'put /purchases/{id}/items': {
    operationId: 'purchaseItemsReplace',
    parameters: ['id', 'X-Requested-With'],
    body: 'PurchaseItemsReplace',
    status: '200',
    answer: 'Purchase',
  },
  'post /purchases/{id}/request-post': {
    operationId: 'purchaseRequestPost',
    parameters: ['id', 'X-Requested-With'],
    status: '200',
    answer: 'Purchase',
  },
  'post /purchases/{id}/post': {
    operationId: 'purchasePost',
    parameters: ['id', 'X-Requested-With'],
    body: 'PurchasePost',
    status: '200',
    answer: 'Purchase',
  },
  'post /purchases/{id}/cancel': {
    operationId: 'purchaseCancel',
    parameters: ['id', 'X-Requested-With'],
    status: '200',
    answer: 'Purchase',
  },
  'get /suppliers/picker': {
    operationId: 'supplierPicker',
    parameters: ['q'],
    status: '200',
  },
};
