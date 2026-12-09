import {
  siteContentSchema,
  siteContentWriteSchema,
  websiteOverviewSchema,
  branchHoursWeekSchema,
  branchHoursWriteSchema,
  branchClosureSchema,
  closureCreateSchema,
  closureUpdateSchema,
  archiveRequestSchema,
  affectedBookingSchema,
  closureResultSchema,
  teamProfileSchema,
  sharePreviewSchema,
  bookingQrSchema,
  revalidateRequestSchema,
  activeBookingsContextSchema,
  adjustmentReasonCreateSchema,
  adjustmentReasonSchema,
  alreadyExistsContextSchema,
  allocationSharesSchema,
  approvalCountsSchema,
  attachmentSchema,
  attachmentUploadSchema,
  documentAttachSchema,
  attendanceEvidenceSchema,
  attendanceExceptionPageSchema,
  attendanceExceptionSchema,
  attendanceQrRevokeSchema,
  attendanceQrSchema,
  attendanceRecordListItemSchema,
  attendanceRecordPageSchema,
  attendanceRecordSchema,
  attendanceStatusSchema,
  attendanceSummaryItemSchema,
  attendanceSummarySchema,
  attendanceTodaySchema,
  attentionItemSchema,
  branchAssignSchema,
  branchAssignmentSchema,
  branchCreateSchema,
  branchEndSchema,
  branchInUseContextSchema,
  branchSchema,
  branchStatusSchema,
  branchStockSummarySchema,
  branchSummarySchema,
  bookingListItemSchema,
  bookingSearchHitSchema,
  branchUpdateSchema,
  cancelReasonCreateSchema,
  cancelReasonOrderSchema,
  cancelReasonSchema,
  cancelReasonUpdateSchema,
  cashRefundLineSchema,
  categoryCreateSchema,
  categoryUpdateSchema,
  closingCloseSchema,
  closingDraftSchema,
  closingListItemSchema,
  clockInSchema,
  correctionSchema,
  clockOutSchema,
  dashboardOverviewSchema,
  manualAttendanceSchema,
  manualClockOutSchema,
  myDashboardSchema,
  resolveSchema,
  todayAttendanceItemSchema,
  voidSchema,
  commissionEstimateSchema,
  commissionPlanCreateSchema,
  commissionPlanNewVersionSchema,
  commissionPlanSchema,
  commissionPlanUpdateSchema,
  commissionPreviewItemSchema,
  companySchema,
  companyUpdateSchema,
  countCreateSchema,
  countItemAddSchema,
  countItemsUpdateSchema,
  countReviewSchema,
  customerArchiveSchema,
  customerCreateSchema,
  customerListItemSchema,
  customerSearchHitSchema,
  customerLookupSchema,
  customerSchema,
  customerStatsSchema,
  customerStatusSchema,
  customerUpdateSchema,
  applyCodeBodySchema,
  priceOverrideRequestSchema,
  availableCodeSchema,
  discountCodeCreateSchema,
  discountCodeSchema,
  discountCodeUpdateSchema,
  productCategoryCreateSchema,
  productCategorySchema,
  productCategoryUpdateSchema,
  productCreateSchema,
  productListItemSchema,
  productSchema,
  productUpdateSchema,
  saleAdjustmentCreateSchema,
  customerCorrectionSchema,
  differenceSaleSchema,
  discountRequestSchema,
  dailyClosingSchema,
  durationRangeSchema,
  employeeCreateSchema,
  employeeListItemSchema,
  employeeSchema,
  employeeStatusSchema,
  employeeUpdateSchema,
  exportCreateSchema,
  exportSchema,
  grantSchema,
  healthSchema,
  importCreateSchema,
  importJobSchema,
  importMappingSchema,
  importOptionsSchema,
  importRowSchema,
  leaveAffectedBookingSchema,
  leaveCreateSchema,
  leavePageSchema,
  leaveSchema,
  leaveTypeCreateSchema,
  leaveTypeSchema,
  leaveTypeUpdateSchema,
  leaveUpdateSchema,
  maintenanceBodySchema,
  meResponseSchema,
  openSaleSchema,
  optionGroupSchema,
  optionsSetSchema,
  optionsViewSchema,
  optionValueSchema,
  outstandingItemSchema,
  paymentListItemSchema,
  paymentMethodCreateSchema,
  paymentMethodSchema,
  priceCellSchema,
  priceGridSchema,
  priceGridWriteSchema,
  priceRowPageSchema,
  priceRowSchema,
  collectorSchema,
  paymentCollectorChangeSchema,
  paymentMethodUpdateSchema,
  paymentSchema,
  commissionLineSchema,
  commissionResultSchema,
  payrollAttendanceItemSchema,
  payrollCategoryCreateSchema,
  payrollCategoryUpdateSchema,
  payrollEntryListItemSchema,
  payrollEntrySchema,
  payrollItemOverrideSchema,
  payrollLineCreateSchema,
  payrollLineSchema,
  payrollLineUpdateSchema,
  payrollRunCreateSchema,
  payrollRunListItemSchema,
  payrollRunSchema,
  payrollRunTotalsSchema,
  permissionSchema,
  planAssignmentCreateSchema,
  planAssignmentSchema,
  planAssignmentUpdateSchema,
  publicRatingSchema,
  problemSchema,
  purchaseCreateSchema,
  purchaseItemsReplaceSchema,
  purchaseListItemSchema,
  purchasePostSchema,
  purchaseSchema,
  purchaseUpdateSchema,
  quoteItemSchema,
  quoteSchema,
  salaryReasonBodySchema,
  cashOutCreateSchema,
  cashOutListItemSchema,
  cashOutReducedSchema,
  cashOutSchema,
  cashOutUpdateSchema,
  cashReturnCreateSchema,
  cashReturnSchema,
  receiptLineSchema,
  receiptListItemSchema,
  receiptLookupSchema,
  receiptViewSchema,
  reportCatalogItemSchema,
  reportResultSchema,
  metricSchema,
  myEarningsSchema,
  reportTableSchema,
  receivableCreateSchema,
  receivableSchema,
  receivableUpdateSchema,
  refundCreateSchema,
  refundItemCreateSchema,
  refundItemSchema,
  refundListItemSchema,
  refundSchema,
  refundSummarySchema,
  removeRequestSchema,
  repaymentCreateSchema,
  requestLookupSchema,
  revokeAllSchema,
  roleAssignSchema,
  roleAssignmentSchema,
  roleCreateSchema,
  rolePermissionsSchema,
  roleRevokeSchema,
  roleSchema,
  roleUpdateSchema,
  saleActionsSchema,
  saleAdjustmentSchema,
  saleDiscountSchema,
  saleItemSchema,
  saleSchema,
  saleSearchHitSchema,
  salarySetSchema,
  searchHitSchema,
  serviceBranchSchema,
  serviceCategorySchema,
  referenceCorrectionSchema,
  serviceCreateSchema,
  SETTING_KEY_PATTERN,
  serviceListItemSchema,
  serviceSchema,
  serviceUpdateSchema,
  sessionSchema,
  settingDefinitionSchema,
  settingHistoryItemSchema,
  settingPutBodySchema,
  settingResetBodySchema,
  settingViewSchema,
  signedUrlSchema,
  socialLinksSchema,
  stockCountListItemSchema,
  stockCountSchema,
  stockCountWithWarningsSchema,
  stockTransferSchema,
  stockTransferWithWarningsSchema,
  supplierCreateSchema,
  supplierPickSchema,
  supplierSchema,
  supplierUpdateSchema,
  systemJobsSchema,
  systemStatusSchema,
  timelineEntrySchema,
  transferCreateSchema,
  transferItemsReplaceSchema,
  transferListItemSchema,
  transferReceiveSchema,
  transferUpdateSchema,
  upcomingBookingSchema,
  variantCellSchema,
  variantSchema,
  userAccessSchema,
  verificationItemSchema,
  visitListItemSchema,
  visitSchema,
  warningSchema,
} from '@point/shared';
import { z } from 'zod';

// The OpenAPI document, generated from the Zod schemas of packages/shared (API-ERR-03 · design D5).
// Paths are relative to `servers[0].url`, as openapi/part1-foundation.yaml writes them. Written to
// dist/openapi.json by `pnpm --filter api openapi`; no documentation endpoint is served. The full
// contract comparison with point-sdd (`openapi:check`) belongs to add-ci-guard-rails.

type JsonSchema = Record<string, unknown>;

const schema = (zodSchema: z.ZodType, io: 'input' | 'output' = 'output'): JsonSchema => {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(zodSchema, {
    io,
    // Zod writes a number literal as `number`; the smallint codes are `integer` in Part 1 (D-DB-03).
    override: ({ zodSchema: source, jsonSchema }) => {
      const def = source._zod.def;
      if (def.type === 'literal' && def.values.every((value) => Number.isInteger(value)))
        jsonSchema.type = 'integer';
    },
  });
  return rest;
};

const PROBLEM_RESPONSE = {
  description: 'Problem details (RFC 9457)',
  content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } },
};

const json = (name: string) => ({
  content: { 'application/json': { schema: { $ref: `#/components/schemas/${name}` } } },
});
const ID_PARAMETER = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};
const ITEM_ID_PARAMETER = { ...ID_PARAMETER, name: 'item_id' };

// add-reports-sales task 1.12 — P8.RPT.01 – .06 as OpenAPI Part 8 lists them (P8.RPT.07, report ⑥, comes with its
// part; P8.RPT.08 – .11 are add-reports-operations's). The query parameters are the ones of §12; the request schemas of each report are in packages/shared.
const REPORT_PARAMETERS = (extra: readonly (string | Record<string, unknown>)[]) => [
  ...['from', 'to'].map((name) => ({
    name,
    in: 'query',
    schema: { type: 'string', format: 'date' },
  })),
  {
    name: 'branch_id',
    in: 'query',
    style: 'form',
    explode: true,
    schema: { type: 'array', items: { type: 'string', format: 'uuid' } },
  },
  ...extra.map((param) =>
    typeof param === 'string' ? { name: param, in: 'query', schema: { type: 'string' } } : param,
  ),
  { name: 'cursor', in: 'query', schema: { type: 'string' } },
  {
    name: 'limit',
    in: 'query',
    schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
  },
];
const uuidListParameter = (name: string) => ({
  name,
  in: 'query',
  style: 'form',
  explode: true,
  schema: { type: 'array', items: { type: 'string', format: 'uuid' } },
});
const reportPath = (
  operationId: string,
  summary: string,
  code: string,
  extra: readonly (string | Record<string, unknown>)[],
  permission = `${code} (branch data)`,
) => ({
  get: {
    tags: ['reports'],
    operationId,
    summary,
    'x-permission': permission,
    parameters: REPORT_PARAMETERS(extra),
    responses: {
      '200': { description: 'OK', ...json('ReportResult') },
      '400': PROBLEM_RESPONSE,
      '401': PROBLEM_RESPONSE,
      '403': PROBLEM_RESPONSE,
      '404': PROBLEM_RESPONSE,
      '422': PROBLEM_RESPONSE,
    },
  },
});
// add-dashboards task 1.6 — P8.DSH.01 – 04 as OpenAPI Part 8 1.7.0 lists them (`dashboardOverview`,
// `dashboardAttention`, `dashboardMe`, `approvalCounts`): four reads open to every staff member; each tile, card and
// approval type is gated by its own code inside the answer (P8-RULE-16), so a caller with none gets empty lists.
const DASHBOARD_PATHS = {
  '/dashboard/overview': {
    get: {
      tags: ['dashboards'],
      operationId: 'dashboardOverview',
      summary: 'Dashboard tiles (P8.DSH.01) — D-DSH-01 / 02',
      'x-permission': 'any staff (read scope) — each tile gated by its report code (contract 13)',
      description: 'Tiles the caller can’t see are absent; live values with as_of.',
      parameters: [
        {
          name: 'branch_id',
          in: 'query',
          schema: { type: 'string', format: 'uuid' },
          description: 'Optional; none = every branch the tile’s code reaches',
        },
        {
          name: 'date',
          in: 'query',
          schema: { type: 'string', format: 'date' },
          description: 'Default today (MMT); a later date answers 422 date_in_future',
        },
      ],
      responses: {
        '200': { description: 'OK', ...json('DashboardOverview') },
        '400': PROBLEM_RESPONSE,
        '401': PROBLEM_RESPONSE,
        '422': PROBLEM_RESPONSE,
      },
    },
  },
  '/dashboard/attention': {
    get: {
      tags: ['dashboards'],
      operationId: 'dashboardAttention',
      summary: 'Needs attention (P8.DSH.02) — AD-DSH-04',
      'x-permission': 'any staff (read scope) — each card gated by its action code',
      parameters: [{ name: 'branch_id', in: 'query', schema: { type: 'string', format: 'uuid' } }],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items', 'generated_at'],
                properties: {
                  items: { type: 'array', items: { $ref: '#/components/schemas/AttentionItem' } },
                  generated_at: { type: 'string', format: 'date-time' },
                },
              },
            },
          },
        },
        '400': PROBLEM_RESPONSE,
        '401': PROBLEM_RESPONSE,
      },
    },
  },
  '/dashboard/me': {
    get: {
      tags: ['dashboards'],
      operationId: 'dashboardMe',
      summary: 'My day — barber home (P8.DSH.03) — D-DSH-03',
      'x-permission': 'any staff — the caller’s own day (self)',
      description:
        'Earnings only when the effective own-earnings flag is ON (COALESCE(employees.show_own_earnings, dashboard.show_own_earnings_all)); never colleagues’ figures.',
      parameters: [
        {
          name: 'date',
          in: 'query',
          schema: { type: 'string', format: 'date' },
          description: 'Default today (MMT)',
        },
      ],
      responses: {
        '200': { description: 'OK', ...json('MyDashboard') },
        '400': PROBLEM_RESPONSE,
        '401': PROBLEM_RESPONSE,
        '422': PROBLEM_RESPONSE,
      },
    },
  },
  '/approvals/counts': {
    get: {
      tags: ['dashboards'],
      operationId: 'approvalCounts',
      summary: 'Approval counts (P8.DSH.04) — AD-NTF-04 / 05',
      'x-permission': 'any staff (read scope) — per type the items the caller may decide',
      description: 'Own requests are never counted (no self-approval).',
      responses: {
        '200': { description: 'OK', ...json('ApprovalCounts') },
        '401': PROBLEM_RESPONSE,
      },
    },
  },
};
const REPORT_PATHS = {
  '/reports': {
    get: {
      tags: ['reports'],
      operationId: 'reportCatalog',
      summary: 'Report catalogue (P8.RPT.01) — AD-RPT-04',
      'x-permission': 'any staff (read scope) — lists only the reports the caller holds a code for',
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  items: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/ReportCatalogItem' },
                  },
                },
                required: ['items'],
              },
            },
          },
        },
        '401': PROBLEM_RESPONSE,
      },
    },
  },
  '/reports/sales': reportPath('reportSales', '① Sales summary (P8.RPT.02)', 'report_sales.view', [
    { name: 'compare', in: 'query', schema: { type: 'boolean' } },
    uuidListParameter('category_id'),
    uuidListParameter('service_id'),
    uuidListParameter('product_id'),
    {
      name: 'line_type',
      in: 'query',
      style: 'form',
      explode: true,
      schema: { type: 'array', items: { type: 'integer', enum: [1, 2, 3] } },
    },
    {
      name: 'group_by',
      in: 'query',
      schema: {
        type: 'string',
        enum: ['day', 'week', 'month', 'branch', 'category', 'service', 'product'],
      },
    },
    { name: 'detail', in: 'query', schema: { type: 'string', enum: ['sales'] } },
    { name: 'sort', in: 'query', schema: { type: 'string' } },
  ]),
  '/reports/barber-performance': reportPath(
    'reportBarberPerformance',
    '② Barber performance (P8.RPT.03)',
    'report_barber_performance.view',
    [
      { name: 'compare', in: 'query', schema: { type: 'boolean' } },
      {
        name: 'employee_id',
        in: 'query',
        style: 'form',
        explode: true,
        schema: { type: 'array', items: { type: 'string', format: 'uuid' } },
      },
      { name: 'detail', in: 'query', schema: { type: 'string', enum: ['visits'] } },
      { name: 'sort', in: 'query', schema: { type: 'string' } },
    ],
  ),
  '/reports/payments': reportPath(
    'reportPayments',
    '③ Payments and KBZPay (P8.RPT.04)',
    'report_payments.view',
    [
      { name: 'compare', in: 'query', schema: { type: 'boolean' } },
      uuidListParameter('payment_method_id'),
      { name: 'verified', in: 'query', schema: { type: 'boolean' } },
      uuidListParameter('collected_by_employee_id'),
      { name: 'detail', in: 'query', schema: { type: 'string', enum: ['payments'] } },
      { name: 'sort', in: 'query', schema: { type: 'string' } },
    ],
  ),
  '/reports/discounts-refunds': reportPath(
    'reportDiscountsRefunds',
    '④ Discounts and refunds (P8.RPT.05)',
    'report_discounts_refunds.view',
    [
      { name: 'compare', in: 'query', schema: { type: 'boolean' } },
      uuidListParameter('discount_code_id'),
      uuidListParameter('employee_id'),
      {
        name: 'detail',
        in: 'query',
        schema: { type: 'string', enum: ['refunds', 'requests', 'adjustments'] },
      },
      { name: 'sort', in: 'query', schema: { type: 'string' } },
    ],
  ),
  '/reports/closing-cash': reportPath(
    'reportClosingCash',
    '⑤ Daily closing and cash (P8.RPT.06)',
    'report_closing_cash.view',
    ['difference_state', 'detail', 'sort'],
  ),
  // add-reports-operations task 1.8 — P8.RPT.08 – .11 (§12): ⑦ is private (company scope only); ⑨ takes `compare`
  // (boolean) and the integer filters `channel` / `location_type`; ⑩ takes the id lists and `movement_type` 1 – 8.
  '/reports/commission-payroll': reportPath(
    'reportCommissionPayroll',
    '⑦ Commission & payroll (P8.RPT.08)',
    'report_commission_payroll.view',
    [uuidListParameter('employee_id'), 'detail'],
    'report_commission_payroll.view (private — company scope)',
  ),
  '/reports/attendance-leave': reportPath(
    'reportAttendanceLeave',
    '⑧ Attendance & leave (P8.RPT.09)',
    'report_attendance_leave.view',
    [uuidListParameter('employee_id'), 'detail'],
  ),
  '/reports/bookings-customers': reportPath(
    'reportBookingsCustomers',
    '⑨ Bookings & customers (P8.RPT.10)',
    'report_bookings_customers.view',
    [
      { name: 'compare', in: 'query', schema: { type: 'boolean' } },
      { name: 'channel', in: 'query', schema: { type: 'integer', enum: [1, 2] } },
      uuidListParameter('booked_employee_id'),
      { name: 'location_type', in: 'query', schema: { type: 'integer', enum: [1, 2] } },
      'detail',
      'sort',
    ],
  ),
  '/reports/stock': reportPath('reportStock', '⑩ Stock (P8.RPT.11)', 'report_stock.view', [
    uuidListParameter('product_id'),
    uuidListParameter('category_id'),
    {
      name: 'movement_type',
      in: 'query',
      style: 'form',
      explode: true,
      schema: { type: 'array', items: { type: 'integer', enum: [1, 2, 3, 4, 5, 6, 7, 8] } },
    },
    'detail',
    'sort',
  ]),
};

// add-branch-management task 3.12 — P1.BR.02 – 05 as Part 1 v1.7 writes them (owner BR1 – BR3).
const BRANCH_PATHS = {
  '/branches': {
    post: {
      tags: ['branches'],
      operationId: 'createBranch',
      summary: 'Create a branch — branch.create (P1.BR.02)',
      'x-permission': 'branch.create (company master: company scope)',
      requestBody: { required: true, ...json('BranchCreate') },
      responses: {
        '201': {
          description: 'Created',
          headers: { Location: { schema: { type: 'string' } } },
          ...json('Branch'),
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/branches/{id}': {
    parameters: [ID_PARAMETER],
    get: {
      tags: ['branches'],
      operationId: 'getBranch',
      summary: 'Branch detail (P1.BR.03)',
      'x-permission': 'any staff',
      responses: { '200': { description: 'OK', ...json('Branch') }, default: PROBLEM_RESPONSE },
    },
    patch: {
      tags: ['branches'],
      operationId: 'patchBranch',
      summary: 'Update a branch — branch.update (P1.BR.04)',
      'x-permission': 'branch.update (branch data: branch in scope)',
      requestBody: { required: true, ...json('BranchUpdate') },
      responses: {
        '200': { description: 'Updated', ...json('Branch') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/branches/{id}/status': {
    parameters: [ID_PARAMETER],
    post: {
      tags: ['branches'],
      operationId: 'setBranchStatus',
      summary: 'Activate / deactivate — branch.delete (P1.BR.05)',
      'x-permission': 'branch.delete (company master: company scope)',
      requestBody: { required: true, ...json('BranchStatusRequest') },
      responses: {
        '200': { description: 'Updated', ...json('Branch') },
        '409': {
          description:
            'branch_in_use { open_bookings, open_sales, active_assignments } (v1.7 — owner BR2); the context is BranchInUseContext',
          content: {
            'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
};

/** Part 1 `components.parameters.XRequestedWith` — the CSRF header of every changing request. */
const X_REQUESTED_WITH = {
  name: 'X-Requested-With',
  in: 'header',
  required: true,
  schema: { type: 'string', enum: ['point-app'] },
  description: 'CSRF guard for cookie-authenticated mutations (API-AUTH-02)',
};

// add-stock-transfers task 4.6 — P6.TRF.01 – 09 as API Part 6 v1.2 and OpenAPI Part 6 1.2.0 write them. Send and
// cancel carry their small bodies inline, as the contract does; every other body and answer is a component.
const TRANSFER_STATUS_QUERY = {
  name: 'status',
  in: 'query',
  schema: { type: 'array', items: { type: 'integer', enum: [0, 1, 2, 3] } },
  style: 'form',
  explode: true,
};
const transferListOk = (item: string, withPaging: boolean) => ({
  description: 'OK',
  content: {
    'application/json': {
      schema: {
        type: 'object',
        required: withPaging ? ['items', 'next_cursor'] : ['items'],
        properties: {
          items: { type: 'array', items: { $ref: `#/components/schemas/${item}` } },
          ...(withPaging
            ? { next_cursor: { type: ['string', 'null'] }, total: { type: ['integer', 'null'] } }
            : {}),
        },
      },
    },
  },
});
// add-payroll-runs A2b — P5.RUN.01 – 04 and 15 (Part 5 §9); the rest of the eleven come with their parts.
const PAYROLL_RUN_STATUS_QUERY = {
  name: 'status',
  in: 'query',
  schema: { type: 'array', items: { type: 'integer', enum: [0, 1, 2, 3, 4, 5] } },
  style: 'form',
  explode: true,
};
const PAYROLL_RUN_PATHS = {
  '/payroll-runs': {
    get: {
      tags: ['payroll'],
      operationId: 'payrollRunList',
      summary: 'Payroll runs, newest period first (P5.RUN.01)',
      'x-permission': 'payroll.view+ (private — company scope)',
      parameters: [
        PAYROLL_RUN_STATUS_QUERY,
        { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'cursor', in: 'query', schema: { type: 'string' } },
        {
          name: 'limit',
          in: 'query',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
        },
      ],
      responses: { '200': transferListOk('PayrollRunListItem', true), default: PROBLEM_RESPONSE },
    },
    post: {
      tags: ['payroll'],
      operationId: 'payrollRunCreate',
      summary: 'Create a DRAFT payroll run (P5.RUN.02)',
      'x-permission': 'payroll.create (private — company scope)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('PayrollRunCreate') },
      responses: {
        '201': { description: 'Created', ...json('PayrollRun') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/payroll-runs/{id}': {
    get: {
      tags: ['payroll'],
      operationId: 'payrollRunGet',
      summary: 'Payroll run detail (P5.RUN.03)',
      'x-permission': 'payroll.view+ (private — company scope)',
      parameters: [ID_PARAMETER],
      responses: {
        '200': { description: 'OK', ...json('PayrollRun') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/payroll-runs/{id}/calculate': {
    post: {
      tags: ['payroll'],
      operationId: 'payrollRunCalculate',
      summary: 'Calculate or recalculate a DRAFT or CALCULATED run (P5.RUN.04)',
      'x-permission': 'payroll.update (private — company scope)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      responses: {
        '200': { description: 'OK', ...json('PayrollRun') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/payroll-runs/{id}/cancel': {
    post: {
      tags: ['payroll'],
      operationId: 'payrollRunCancel',
      summary: 'Cancel a DRAFT or CALCULATED run (P5.RUN.15)',
      'x-permission': 'payroll.delete (private — company scope)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: true, ...json('ReasonBody') },
      responses: {
        '200': { description: 'OK', ...json('PayrollRun') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
};
const TRANSFER_PATHS = {
  '/stock-transfers': {
    get: {
      tags: ['transfers'],
      operationId: 'transferList',
      summary: 'Transfers — either branch in scope (P6.TRF.01)',
      'x-permission': 'transfer.view+ (branch data — either branch)',
      parameters: [
        TRANSFER_STATUS_QUERY,
        { name: 'branch_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
        {
          name: 'direction',
          in: 'query',
          schema: { type: 'string', enum: ['in', 'out', 'any'], default: 'any' },
        },
        { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
        {
          name: 'flag',
          in: 'query',
          schema: { type: 'string', enum: ['short', 'over', 'in_transit'] },
        },
        { name: 'cursor', in: 'query', schema: { type: 'string' } },
        {
          name: 'limit',
          in: 'query',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
        },
      ],
      responses: { '200': transferListOk('TransferListItem', true), default: PROBLEM_RESPONSE },
    },
    post: {
      tags: ['transfers'],
      operationId: 'transferCreate',
      summary: 'Create a DRAFT transfer (P6.TRF.03) — D-STK-03',
      'x-permission': 'transfer.create (branch data — the sending branch)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('TransferCreate') },
      responses: {
        '201': { description: 'Created', ...json('StockTransfer') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/me/stock-transfers': {
    get: {
      tags: ['transfers'],
      operationId: 'myTransferList',
      summary: 'Transfers I may receive (P6.TRF.02) — owner D4',
      'x-permission':
        'self (named receiver, or staff of the receiving branch for BRANCH_STAFF transfers)',
      parameters: [TRANSFER_STATUS_QUERY],
      responses: { '200': transferListOk('TransferListItem', false), default: PROBLEM_RESPONSE },
    },
  },
  '/stock-transfers/{id}': {
    get: {
      tags: ['transfers'],
      operationId: 'transferGet',
      summary: 'Transfer detail (P6.TRF.04)',
      'x-permission': 'transfer.view+ (branch data — either branch) | self (receiver — owner D4)',
      parameters: [ID_PARAMETER],
      responses: {
        '200': { description: 'OK', ...json('StockTransfer') },
        default: PROBLEM_RESPONSE,
      },
    },
    patch: {
      tags: ['transfers'],
      operationId: 'transferUpdate',
      summary: 'Edit a DRAFT (P6.TRF.05)',
      'x-permission': 'transfer.update (branch data — the sending branch)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: true, ...json('TransferUpdate') },
      responses: {
        '200': { description: 'OK', ...json('StockTransfer') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/stock-transfers/{id}/items': {
    put: {
      tags: ['transfers'],
      operationId: 'transferItemsReplace',
      summary: 'Replace DRAFT lines (P6.TRF.06)',
      'x-permission': 'transfer.update (branch data — the sending branch)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: true, ...json('TransferItemsReplace') },
      responses: {
        '200': { description: 'OK', ...json('StockTransfer') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/stock-transfers/{id}/send': {
    post: {
      tags: ['transfers'],
      operationId: 'transferSend',
      summary: 'Send — stock leaves the branch (P6.TRF.07) — D-STK-03 / REC-14',
      'x-permission': 'transfer.send (branch data — the sending branch)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['expected_updated_at'],
              properties: { expected_updated_at: { type: 'string', format: 'date-time' } },
            },
          },
        },
      },
      responses: {
        '200': { description: 'OK', ...json('StockTransferWithWarnings') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/stock-transfers/{id}/receive': {
    post: {
      tags: ['transfers'],
      operationId: 'transferReceive',
      summary: 'Receive with actual quantities (P6.TRF.08) — D-STK-03, owner D4, research E7',
      'x-permission':
        'transfer.receive (branch data — the receiving branch) | self (named receiver, or staff of the receiving branch)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: true, ...json('TransferReceive') },
      responses: {
        '200': { description: 'OK', ...json('StockTransferWithWarnings') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/stock-transfers/{id}/cancel': {
    post: {
      tags: ['transfers'],
      operationId: 'transferCancel',
      summary: 'Cancel a DRAFT (P6.TRF.09)',
      'x-permission': 'transfer.delete (branch data — the sending branch)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['reason'],
              properties: { reason: { type: 'string', minLength: 1, maxLength: 1000 } },
            },
          },
        },
      },
      responses: {
        '200': { description: 'OK', ...json('StockTransfer') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
};

// add-stock-counts task 4.5 — P6.CNT.01 – 08 as API Part 6 v1.2 and OpenAPI Part 6 1.2.0 write them. The post and
// cancel bodies are small and inline, as the contract has them; every other body and answer is a component.
const COUNT_STATUS_QUERY = {
  name: 'status',
  in: 'query',
  description: 'Repeatable',
  schema: { type: 'array', items: { type: 'integer', enum: [0, 1, 2] } },
  style: 'form',
  explode: true,
};
const COUNT_PATHS = {
  '/stock-counts': {
    get: {
      tags: ['counts'],
      operationId: 'countList',
      summary: 'Stock counts (P6.CNT.01)',
      'x-permission': 'stock.view+ (branch data — scope-filtered)',
      parameters: [
        { name: 'branch_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
        COUNT_STATUS_QUERY,
        { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'cursor', in: 'query', schema: { type: 'string' } },
        {
          name: 'limit',
          in: 'query',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
        },
      ],
      responses: { '200': transferListOk('StockCountListItem', true), default: PROBLEM_RESPONSE },
    },
    post: {
      tags: ['counts'],
      operationId: 'countStart',
      summary:
        'Start a count — whole branch or categories (P6.CNT.02) — D-STK-05, F-P6-07, owner D8',
      'x-permission': 'stock.count (branch data — the branch)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('CountCreate') },
      responses: {
        '201': { description: 'Created', ...json('StockCount') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/stock-counts/{id}': {
    get: {
      tags: ['counts'],
      operationId: 'countGet',
      summary: 'Count detail — blind while in progress (P6.CNT.03) — owner D8',
      'x-permission': 'stock.view+ (branch data)',
      parameters: [ID_PARAMETER],
      responses: { '200': { description: 'OK', ...json('StockCount') }, default: PROBLEM_RESPONSE },
    },
  },
  '/stock-counts/{id}/items': {
    patch: {
      tags: ['counts'],
      operationId: 'countItemsUpdate',
      summary: 'Enter counted quantities (P6.CNT.04)',
      'x-permission': 'stock.count (branch data)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: true, ...json('CountItemsUpdate') },
      responses: { '200': { description: 'OK', ...json('StockCount') }, default: PROBLEM_RESPONSE },
    },
    post: {
      tags: ['counts'],
      operationId: 'countItemAdd',
      summary: 'Add a product found on the shelf (P6.CNT.05)',
      'x-permission': 'stock.count (branch data)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: true, ...json('CountItemAdd') },
      responses: { '200': { description: 'OK', ...json('StockCount') }, default: PROBLEM_RESPONSE },
    },
  },
  '/stock-counts/{id}/review': {
    get: {
      tags: ['counts'],
      operationId: 'countReview',
      summary: 'Review differences before posting (P6.CNT.06) — owner D8',
      'x-permission': 'stock.count (branch data)',
      parameters: [
        ID_PARAMETER,
        {
          name: 'filter',
          in: 'query',
          schema: { type: 'string', enum: ['all', 'uncounted', 'different'], default: 'all' },
        },
      ],
      responses: {
        '200': { description: 'OK', ...json('CountReview') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/stock-counts/{id}/post': {
    post: {
      tags: ['counts'],
      operationId: 'countPost',
      summary: 'Post — COUNT_ADJUST per difference (P6.CNT.07) — owner D9',
      'x-permission': 'stock.count (branch data)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: {
        required: false,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: { expected_updated_at: { type: 'string', format: 'date-time' } },
            },
          },
        },
      },
      responses: {
        '200': { description: 'OK', ...json('StockCountWithWarnings') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/stock-counts/{id}/cancel': {
    post: {
      tags: ['counts'],
      operationId: 'countCancel',
      summary: 'Cancel a count (P6.CNT.08)',
      'x-permission': 'stock.count (branch data)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['reason'],
              properties: { reason: { type: 'string', minLength: 1, maxLength: 1000 } },
            },
          },
        },
      },
      responses: { '200': { description: 'OK', ...json('StockCount') }, default: PROBLEM_RESPONSE },
    },
  },
};
// add-product-catalogue task 6.4 — P6.CAT.01 – 06, P6.PRD.01 / 03 – 07, P6.SUP.01 / 03 – 07 and P6.RSN.01 – 05 as API Part 6 and
// OpenAPI Part 6 write them (the two pickers belong to add-stock-levels-usage and add-purchases). The list answers and the
// small bodies are inline, as the contract has them; every other body and answer is a component.
const CATALOGUE_PATHS = {
  '/product-categories': {
    get: {
      tags: ['product-categories'],
      operationId: 'productCategoryList',
      summary: 'Product categories (P6.CAT.01) — F-P6-01',
      'x-permission':
        'any staff (read scope) — operational for ACTIVE rows; status=0 or include_archived=true -> product.view+ (company master, read-only at branch scope)',
      parameters: [
        {
          name: 'status',
          in: 'query',
          schema: { type: 'array', items: { type: 'integer', enum: [0, 1] } },
          style: 'form',
          explode: true,
        },
        { name: 'include_archived', in: 'query', schema: { type: 'boolean', default: false } },
      ],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  items: { type: 'array', items: { $ref: '#/components/schemas/ProductCategory' } },
                },
                required: ['items'],
              },
            },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
    post: {
      tags: ['product-categories'],
      operationId: 'productCategoryCreate',
      summary: 'Add a product category (P6.CAT.02)',
      'x-permission': 'product.create (company master — company scope)',
      description: 'Name unique among non-archived (409 already_exists).',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('ProductCategoryCreate') },
      responses: {
        '201': { description: 'Created', ...json('ProductCategory') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/product-categories/order': {
    put: {
      tags: ['product-categories'],
      operationId: 'productCategoryReorder',
      summary: 'Reorder categories (P6.CAT.06)',
      'x-permission': 'product.update (company master — company scope)',
      description: 'Must contain every non-archived id (400 validation).',
      parameters: [X_REQUESTED_WITH],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                ids: { type: 'array', items: { type: 'string', format: 'uuid' }, minItems: 1 },
              },
              required: ['ids'],
            },
          },
        },
      },
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  items: { type: 'array', items: { $ref: '#/components/schemas/ProductCategory' } },
                },
                required: ['items'],
              },
            },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/product-categories/{id}': {
    patch: {
      tags: ['product-categories'],
      operationId: 'productCategoryUpdate',
      summary: 'Edit a category (P6.CAT.03)',
      'x-permission': 'product.update (company master — company scope)',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      requestBody: { required: true, ...json('ProductCategoryUpdate') },
      responses: {
        '200': { description: 'OK', ...json('ProductCategory') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/product-categories/{id}/archive': {
    post: {
      tags: ['product-categories'],
      operationId: 'productCategoryArchive',
      summary: 'Archive a category (P6.CAT.04)',
      'x-permission': 'product.delete (company master — company scope)',
      description: '409 category_in_use { count } while non-archived products belong to it.',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      responses: {
        '200': { description: 'OK', ...json('ProductCategory') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/product-categories/{id}/restore': {
    post: {
      tags: ['product-categories'],
      operationId: 'productCategoryRestore',
      summary: 'Restore a category (P6.CAT.05)',
      'x-permission': 'product.delete (company master — company scope)',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      responses: {
        '200': { description: 'OK', ...json('ProductCategory') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/products': {
    get: {
      tags: ['products'],
      operationId: 'productList',
      summary: 'Products list (P6.PRD.01) — AD-STK-01',
      'x-permission': 'product.view+ (company master — any scope, read-only at branch scope)',
      parameters: [
        { name: 'q', in: 'query', schema: { type: 'string' } },
        { name: 'category_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
        { name: 'sellable', in: 'query', schema: { type: 'boolean' } },
        {
          name: 'status',
          in: 'query',
          schema: { type: 'array', items: { type: 'integer', enum: [0, 1] } },
          style: 'form',
          explode: true,
        },
        { name: 'include_archived', in: 'query', schema: { type: 'boolean', default: false } },
        { name: 'branch_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
        {
          name: 'sort',
          in: 'query',
          schema: {
            type: 'string',
            enum: ['name', 'category', '-updated_at'],
            default: 'category',
          },
        },
        { name: 'cursor', in: 'query', schema: { type: 'string' } },
        {
          name: 'limit',
          in: 'query',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
        },
      ],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  items: { type: 'array', items: { $ref: '#/components/schemas/ProductListItem' } },
                  next_cursor: { type: ['string', 'null'] },
                  total: { type: ['integer', 'null'] },
                },
                required: ['items', 'next_cursor'],
              },
            },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
    post: {
      tags: ['products'],
      operationId: 'productCreate',
      summary: 'Add a product (P6.PRD.03) — F-P6-02',
      'x-permission': 'product.create (company master — company scope)',
      description:
        'Sellable ⇒ sell_price_amount required; shop-use ⇒ no price (400 validation — DB products_sell_price_chk). 409 already_exists (name / SKU among non-archived). 422 category_inactive.',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('ProductCreate') },
      responses: {
        '201': { description: 'Created', ...json('Product') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/products/{id}': {
    get: {
      tags: ['products'],
      operationId: 'productGet',
      summary: 'Product detail + stock per branch (P6.PRD.04)',
      'x-permission': 'product.view+ (company master — any scope)',
      description:
        'branches[] = the branches in the caller read scope; last_unit_cost_amount only for purchase.view+ holders (else null).',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
      ],
      responses: { '200': { description: 'OK', ...json('Product') }, default: PROBLEM_RESPONSE },
    },
    patch: {
      tags: ['products'],
      operationId: 'productUpdate',
      summary: 'Edit a product (P6.PRD.05)',
      'x-permission': 'product.update (company master — company scope)',
      description:
        'is_sellable false ⇒ the price is cleared; true ⇒ sell_price_amount required. New price applies to lines added from now (sale lines keep their snapshot). status 0 = INACTIVE: no new sales / purchases; stock can still be moved, counted, adjusted. v1.2 (PC6) — a category_id change to an INACTIVE or archived category → 422 category_inactive.',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      requestBody: { required: true, ...json('ProductUpdate') },
      responses: { '200': { description: 'OK', ...json('Product') }, default: PROBLEM_RESPONSE },
    },
  },
  '/products/{id}/archive': {
    post: {
      tags: ['products'],
      operationId: 'productArchive',
      summary: 'Archive a product (P6.PRD.06) — D-DAT-05, AD-STK-01',
      'x-permission': 'product.delete (company master — company scope)',
      description:
        '409 product_has_stock { branches: [{ branch_id, quantity }], in_transit_quantity } while any branch quantity ≠ 0 or a SENT transfer carries it (research E8) · 409 product_in_open_documents { purchases, transfers, counts, sales } while a DRAFT purchase / DRAFT transfer / IN_PROGRESS count / OPEN sale line has it.',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      responses: { '200': { description: 'OK', ...json('Product') }, default: PROBLEM_RESPONSE },
    },
  },
  '/products/{id}/restore': {
    post: {
      tags: ['products'],
      operationId: 'productRestore',
      summary: 'Restore a product (P6.PRD.07)',
      'x-permission': 'product.delete (company master — company scope)',
      description:
        "409 already_exists when the name / SKU is now taken. v1.2 (PC6) — 422 category_inactive when the product's category is INACTIVE or archived now.",
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      responses: { '200': { description: 'OK', ...json('Product') }, default: PROBLEM_RESPONSE },
    },
  },
  '/suppliers': {
    get: {
      tags: ['suppliers'],
      operationId: 'supplierList',
      summary: 'Suppliers list (P6.SUP.01)',
      'x-permission': 'supplier.view+ (company master — any scope, read-only at branch scope)',
      parameters: [
        { name: 'q', in: 'query', schema: { type: 'string' } },
        {
          name: 'status',
          in: 'query',
          schema: { type: 'array', items: { type: 'integer', enum: [0, 1] } },
          style: 'form',
          explode: true,
        },
        { name: 'include_archived', in: 'query', schema: { type: 'boolean', default: false } },
        { name: 'cursor', in: 'query', schema: { type: 'string' } },
        {
          name: 'limit',
          in: 'query',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
        },
      ],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  items: { type: 'array', items: { $ref: '#/components/schemas/Supplier' } },
                  next_cursor: { type: ['string', 'null'] },
                  total: { type: ['integer', 'null'] },
                },
                required: ['items', 'next_cursor'],
              },
            },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
    post: {
      tags: ['suppliers'],
      operationId: 'supplierCreate',
      summary: 'Add a supplier (P6.SUP.03)',
      'x-permission': 'supplier.create (company master — company scope)',
      description: 'Name unique among non-archived (409 already_exists).',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('SupplierCreate') },
      responses: {
        '201': { description: 'Created', ...json('Supplier') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/suppliers/{id}': {
    get: {
      tags: ['suppliers'],
      operationId: 'supplierGet',
      summary: 'Supplier detail (P6.SUP.04)',
      'x-permission': 'supplier.view+ (company master — any scope)',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
      ],
      responses: { '200': { description: 'OK', ...json('Supplier') }, default: PROBLEM_RESPONSE },
    },
    patch: {
      tags: ['suppliers'],
      operationId: 'supplierUpdate',
      summary: 'Edit a supplier (P6.SUP.05)',
      'x-permission': 'supplier.update (company master — company scope)',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      requestBody: { required: true, ...json('SupplierUpdate') },
      responses: { '200': { description: 'OK', ...json('Supplier') }, default: PROBLEM_RESPONSE },
    },
  },
  '/suppliers/{id}/archive': {
    post: {
      tags: ['suppliers'],
      operationId: 'supplierArchive',
      summary: 'Archive a supplier (P6.SUP.06)',
      'x-permission': 'supplier.delete (company master — company scope)',
      description: 'Purchases keep the reference; the picker no longer offers it.',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      responses: { '200': { description: 'OK', ...json('Supplier') }, default: PROBLEM_RESPONSE },
    },
  },
  '/suppliers/{id}/restore': {
    post: {
      tags: ['suppliers'],
      operationId: 'supplierRestore',
      summary: 'Restore a supplier (P6.SUP.07)',
      'x-permission': 'supplier.delete (company master — company scope)',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      responses: { '200': { description: 'OK', ...json('Supplier') }, default: PROBLEM_RESPONSE },
    },
  },
  '/stock-adjustment-reasons': {
    get: {
      tags: ['adjustment-reasons'],
      operationId: 'adjustmentReasonList',
      summary: 'Adjustment reasons (P6.RSN.01) — 🔒 D-STK-05',
      'x-permission':
        'any staff (read scope) — operational for ACTIVE rows; status=0 -> stock_adjustment_reason.view+ (company master)',
      parameters: [
        {
          name: 'status',
          in: 'query',
          schema: { type: 'array', items: { type: 'integer', enum: [0, 1] } },
          style: 'form',
          explode: true,
        },
      ],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  items: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/AdjustmentReason' },
                  },
                },
                required: ['items'],
              },
            },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
    post: {
      tags: ['adjustment-reasons'],
      operationId: 'adjustmentReasonCreate',
      summary: 'Add a reason (P6.RSN.02)',
      'x-permission': 'stock_adjustment_reason.create (company master — company scope)',
      description: '409 already_exists (name_mm unique — DB, disabled rows included).',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('AdjustmentReasonCreate') },
      responses: {
        '201': { description: 'Created', ...json('AdjustmentReason') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/stock-adjustment-reasons/order': {
    put: {
      tags: ['adjustment-reasons'],
      operationId: 'adjustmentReasonReorder',
      summary: 'Reorder reasons (P6.RSN.05)',
      'x-permission': 'stock_adjustment_reason.update (company master — company scope)',
      parameters: [X_REQUESTED_WITH],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                ids: { type: 'array', items: { type: 'string', format: 'uuid' }, minItems: 1 },
              },
              required: ['ids'],
            },
          },
        },
      },
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  items: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/AdjustmentReason' },
                  },
                },
                required: ['items'],
              },
            },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/stock-adjustment-reasons/{id}': {
    patch: {
      tags: ['adjustment-reasons'],
      operationId: 'adjustmentReasonUpdate',
      summary: 'Rename a reason (P6.RSN.03)',
      'x-permission': 'stock_adjustment_reason.update (company master — company scope)',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                name_mm: { type: 'string', minLength: 1, maxLength: 150 },
                name_en: { type: ['string', 'null'], maxLength: 150 },
                expected_updated_at: { type: 'string', format: 'date-time' },
              },
              required: ['expected_updated_at'],
            },
          },
        },
      },
      responses: {
        '200': { description: 'OK', ...json('AdjustmentReason') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/stock-adjustment-reasons/{id}/status': {
    post: {
      tags: ['adjustment-reasons'],
      operationId: 'adjustmentReasonSetStatus',
      summary: 'Disable / enable a reason (P6.RSN.04) — 🔒 D-STK-05 "disable only, never delete"',
      'x-permission': 'stock_adjustment_reason.delete (company master — company scope)',
      description:
        '409 reason_in_use_by_setting { key: "stock.refund_damaged_reason_id" } when disabling the reason the refund write-off uses (research E10).',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: { status: { type: 'integer', enum: [0, 1] } },
              required: ['status'],
            },
          },
        },
      },
      responses: {
        '200': { description: 'OK', ...json('AdjustmentReason') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
};

// add-purchases task 4.8 — P6.PUR.01 – 08 and P6.SUP.02 as API Part 6 v1.2 and OpenAPI Part 6 1.2.0 write them.
// The cancel body is small and inline, as the contract has it; every other body and answer is a component.
const PURCHASE_PATHS = {
  '/purchases': {
    get: {
      tags: ['purchases'],
      operationId: 'purchaseList',
      summary: 'Purchases list (P6.PUR.01) — AD-STK-03',
      'x-permission':
        'purchase.view+ (branch data — a purchase is listed when any line branch is in scope)',
      parameters: [
        {
          name: 'status',
          in: 'query',
          schema: { type: 'array', items: { type: 'integer', enum: [0, 1, 2] } },
          style: 'form',
          explode: true,
        },
        { name: 'branch_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
        { name: 'supplier_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
        { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'q', in: 'query', schema: { type: 'string' } },
        { name: 'post_requested', in: 'query', schema: { type: 'boolean' } },
        {
          name: 'sort',
          in: 'query',
          schema: {
            type: 'string',
            enum: ['-purchased_at', 'purchased_at', '-created_at'],
            default: '-purchased_at',
          },
        },
        { name: 'cursor', in: 'query', schema: { type: 'string' } },
        {
          name: 'limit',
          in: 'query',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
        },
      ],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items', 'next_cursor'],
                properties: {
                  items: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/PurchaseListItem' },
                  },
                  next_cursor: { type: ['string', 'null'] },
                  total: { type: ['integer', 'null'] },
                },
              },
            },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
    post: {
      tags: ['purchases'],
      operationId: 'purchaseCreate',
      summary: 'Create a DRAFT purchase (P6.PUR.02) — D-STK-02, owner D2',
      'x-permission': 'purchase.create (branch data — every line branch)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('PurchaseCreate') },
      responses: {
        '201': { description: 'Created', ...json('Purchase') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/purchases/{id}': {
    get: {
      tags: ['purchases'],
      operationId: 'purchaseGet',
      summary: 'Purchase detail + per-branch totals (P6.PUR.03) — owner D3 review step',
      'x-permission': 'purchase.view+ (branch data — any line branch in scope)',
      parameters: [ID_PARAMETER],
      responses: { '200': { description: 'OK', ...json('Purchase') }, default: PROBLEM_RESPONSE },
    },
    patch: {
      tags: ['purchases'],
      operationId: 'purchaseUpdate',
      summary: 'Edit DRAFT header (P6.PUR.04)',
      'x-permission': 'purchase.update (branch data — every line branch)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: true, ...json('PurchaseUpdate') },
      responses: { '200': { description: 'OK', ...json('Purchase') }, default: PROBLEM_RESPONSE },
    },
  },
  '/purchases/{id}/items': {
    put: {
      tags: ['purchases'],
      operationId: 'purchaseItemsReplace',
      summary: 'Replace DRAFT lines by id (P6.PUR.05) — owner OPEN-40 (c)',
      'x-permission': 'purchase.update (branch data — every old and new line branch)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: true, ...json('PurchaseItemsReplace') },
      responses: { '200': { description: 'OK', ...json('Purchase') }, default: PROBLEM_RESPONSE },
    },
  },
  '/purchases/{id}/request-post': {
    post: {
      tags: ['purchases'],
      operationId: 'purchaseRequestPost',
      summary: '"Send to admin for posting" (P6.PUR.06) — owner D2',
      'x-permission': 'purchase.update (branch data — every line branch)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      responses: { '200': { description: 'OK', ...json('Purchase') }, default: PROBLEM_RESPONSE },
    },
  },
  '/purchases/{id}/post': {
    post: {
      tags: ['purchases'],
      operationId: 'purchasePost',
      summary:
        'Post: stock in + one expense per branch (P6.PUR.07) — F-P6-03, F-P7-05, owner D1 / D2 / D3',
      'x-permission': 'purchase.post (branch data — every line branch; Admin seed)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: true, ...json('PurchasePost') },
      responses: { '200': { description: 'OK', ...json('Purchase') }, default: PROBLEM_RESPONSE },
    },
  },
  '/purchases/{id}/cancel': {
    post: {
      tags: ['purchases'],
      operationId: 'purchaseCancel',
      summary: 'Cancel a DRAFT (P6.PUR.08)',
      'x-permission': 'purchase.delete (branch data — every line branch)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['reason'],
              properties: { reason: { type: 'string', minLength: 1, maxLength: 1000 } },
            },
          },
        },
      },
      responses: { '200': { description: 'OK', ...json('Purchase') }, default: PROBLEM_RESPONSE },
    },
  },
  '/suppliers/picker': {
    get: {
      tags: ['suppliers'],
      operationId: 'supplierPicker',
      summary: 'Supplier picker for the purchase form (P6.SUP.02)',
      'x-permission': 'any staff (read scope) — operational',
      parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items'],
                properties: {
                  items: { type: 'array', items: { $ref: '#/components/schemas/SupplierPick' } },
                },
              },
            },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
};

// add-booking-cancel-reasons A2 / A3 — P3.CRS.01 – 05 as API Part 3 v1.2 and OpenAPI Part 3 1.2.0 write
// them (owner CR1).
const CANCEL_REASON_LIST = {
  description: 'OK',
  content: {
    'application/json': {
      schema: {
        type: 'object',
        properties: {
          items: { type: 'array', items: { $ref: '#/components/schemas/CancelReason' } },
        },
        required: ['items'],
      },
    },
  },
};
// add-commission-plans A2 / A3 — P5.COM.01, 02 and 04 – 07 as OpenAPI Part 5 writes them; the detail and the
// six assignment and preview operations come with their controllers (A4 – A6).
const COMMISSION_PATHS = {
  // add-commission-estimate — P5.CMS.02: the caller's own figures; 403 `earnings_hidden` while the flag is OFF.
  '/me/earnings': {
    get: {
      tags: ['commission'],
      operationId: 'myEarnings',
      summary:
        'Own sales and commission estimate of a month (P5.CMS.02) — own figures only, no-store',
      'x-permission': 'self (own-earnings flag ON)',
      parameters: [
        {
          name: 'month',
          in: 'query',
          required: false,
          schema: { type: 'string', pattern: '^[0-9]{4}-(0[1-9]|1[0-2])$' },
        },
      ],
      responses: { '200': { description: 'OK', ...json('MyEarnings') }, default: PROBLEM_RESPONSE },
    },
  },
  '/commission-plans/{id}': {
    patch: {
      tags: ['commission'],
      operationId: 'commissionPlanUpdate',
      summary:
        'Edit a plan: names, description, status, tiers of a never-assigned plan (P5.COM.04)',
      'x-permission': 'commission.update (private: company scope only)',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      requestBody: { required: true, ...json('CommissionPlanUpdate') },
      responses: {
        '200': { description: 'OK', ...json('CommissionPlan') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/commission-plans/{id}/new-version': {
    post: {
      tags: ['commission'],
      operationId: 'commissionPlanNewVersion',
      summary: 'Copy a plan as a new plan (P5.COM.05)',
      'x-permission': 'commission.create (private: company scope only)',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      requestBody: { required: false, ...json('CommissionPlanNewVersion') },
      responses: {
        '201': { description: 'Created', ...json('CommissionPlan') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/commission-plans/{id}/archive': {
    post: {
      tags: ['commission'],
      operationId: 'commissionPlanArchive',
      summary: 'Archive a plan (P5.COM.06)',
      'x-permission': 'commission.delete (private: company scope only)',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      responses: {
        '200': { description: 'OK', ...json('CommissionPlan') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/commission-plans/{id}/restore': {
    post: {
      tags: ['commission'],
      operationId: 'commissionPlanRestore',
      summary: 'Restore an archived plan (P5.COM.07)',
      'x-permission': 'commission.delete (private: company scope only)',
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        X_REQUESTED_WITH,
      ],
      responses: {
        '200': { description: 'OK', ...json('CommissionPlan') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/commission-plans': {
    get: {
      tags: ['commission'],
      operationId: 'commissionPlanList',
      summary: 'Commission plans with their tiers and in-use flags (P5.COM.01)',
      'x-permission': 'commission.view+ (private: company scope only)',
      parameters: [
        {
          name: 'status',
          in: 'query',
          schema: { type: 'array', items: { type: 'integer', enum: [0, 1] } },
          description: 'Repeatable; default 1',
          style: 'form',
          explode: true,
        },
        { name: 'include_archived', in: 'query', schema: { type: 'boolean', default: false } },
      ],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  items: { type: 'array', items: { $ref: '#/components/schemas/CommissionPlan' } },
                },
                required: ['items'],
              },
            },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
    post: {
      tags: ['commission'],
      operationId: 'commissionPlanCreate',
      summary: 'Create a commission plan with its tiers (P5.COM.02)',
      'x-permission': 'commission.create (private: company scope only)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('CommissionPlanCreate') },
      responses: {
        '201': { description: 'Created', ...json('CommissionPlan') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
};

const CANCEL_REASON_PATHS = {
  '/booking-cancel-reasons': {
    get: {
      tags: ['cancel-reasons'],
      operationId: 'cancelReasonList',
      summary: 'Cancel reasons for the cancel dialog (P3.CRS.01) — D-BKG-14',
      'x-permission':
        'any staff (read scope) — operational; include_archived=true -> booking_cancel_reason.view+',
      parameters: [
        {
          name: 'status',
          in: 'query',
          schema: { type: 'array', items: { type: 'integer', enum: [0, 1] } },
          description: 'Repeatable; default 1',
          style: 'form',
          explode: true,
        },
        { name: 'include_archived', in: 'query', schema: { type: 'boolean', default: false } },
      ],
      responses: { '200': CANCEL_REASON_LIST, default: PROBLEM_RESPONSE },
    },
    post: {
      tags: ['cancel-reasons'],
      operationId: 'cancelReasonCreate',
      summary: 'Add a cancel reason (P3.CRS.02)',
      'x-permission': 'booking_cancel_reason.create (company master: company scope)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('CancelReasonCreate') },
      responses: {
        '201': { description: 'Created', ...json('CancelReason') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/booking-cancel-reasons/order': {
    put: {
      tags: ['cancel-reasons'],
      operationId: 'cancelReasonReorder',
      summary: 'Reorder (P3.CRS.05)',
      'x-permission': 'booking_cancel_reason.update (company master: company scope)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('CancelReasonOrder') },
      responses: { '200': CANCEL_REASON_LIST, default: PROBLEM_RESPONSE },
    },
  },
  '/booking-cancel-reasons/{id}': {
    patch: {
      tags: ['cancel-reasons'],
      operationId: 'cancelReasonUpdate',
      summary: 'Edit a cancel reason (P3.CRS.03)',
      'x-permission': 'booking_cancel_reason.update (company master: company scope)',
      description: 'System row (system_code 1): only the names may change — 409 system_row.',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: true, ...json('CancelReasonUpdate') },
      responses: {
        '200': { description: 'OK', ...json('CancelReason') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/booking-cancel-reasons/{id}/archive': {
    post: {
      tags: ['cancel-reasons'],
      operationId: 'cancelReasonArchive',
      summary: 'Archive a cancel reason (P3.CRS.04)',
      'x-permission': 'booking_cancel_reason.delete (company master: company scope)',
      description: 'System row → 409 system_row.',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      responses: {
        '200': { description: 'OK', ...json('CancelReason') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
};

// add-attendance-clock A2 — P5.QR.01 – 03 as OpenAPI Part 5 writes them: the branch's attendance QR, read
// with `attendance_qr.view⁺`, issued with `attendance_qr.create`, revoked with `attendance_qr.delete`. The
// four own-clock paths (P5.ATT.01 – 04) come with A3 and A4.
const QR_PATH_RESPONSES = { '404': PROBLEM_RESPONSE, default: PROBLEM_RESPONSE };
const ATTENDANCE_QR_PATHS = {
  '/branches/{id}/attendance-qr': {
    parameters: [ID_PARAMETER],
    get: {
      tags: ['attendance-qr'],
      operationId: 'attendanceQrGet',
      summary: 'Branch attendance QR — active token + history (P5.QR.01) — AD-QR-02',
      'x-permission': 'attendance_qr.view+ (branch data)',
      responses: { '200': { description: 'OK', ...json('AttendanceQr') }, ...QR_PATH_RESPONSES },
    },
    post: {
      tags: ['attendance-qr'],
      operationId: 'attendanceQrIssue',
      summary: 'Issue / regenerate the token (P5.QR.02)',
      'x-permission': 'attendance_qr.create (branch data)',
      description: 'The active token is revoked in the same transaction (history kept).',
      parameters: [X_REQUESTED_WITH],
      responses: {
        '201': { description: 'Created', ...json('AttendanceQr') },
        ...QR_PATH_RESPONSES,
      },
    },
  },
  '/branches/{id}/attendance-qr/revoke': {
    parameters: [ID_PARAMETER],
    post: {
      tags: ['attendance-qr'],
      operationId: 'attendanceQrRevoke',
      summary: 'Revoke without replacement (P5.QR.03)',
      'x-permission': 'attendance_qr.delete (branch data)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: false, ...json('AttendanceQrRevokeRequest') },
      responses: { '200': { description: 'OK', ...json('AttendanceQr') }, ...QR_PATH_RESPONSES },
    },
  },
};

// add-attendance-clock A3 / A4 — P5.ATT.01 – 04 as OpenAPI Part 5 writes them: the own clock, `@Self()`. A repeat
// within 120 seconds answers 200 with `Idempotent-Replayed: true` (a natural replay — no Idempotency-Key).
const ATTENDANCE_OWN_PATHS = {
  '/me/attendance/status': {
    get: {
      tags: ['attendance-self'],
      operationId: 'myAttendanceStatus',
      summary: 'Clock screen status: mode, open record, today blocks, branches (P5.ATT.01)',
      'x-permission': 'self',
      responses: {
        '200': { description: 'OK', ...json('AttendanceStatus') },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/me/attendance/clock-in': {
    post: {
      tags: ['attendance-self'],
      operationId: 'clockIn',
      summary: 'Clock in with the branch QR token and the position (P5.ATT.02) — AD-ATT-01',
      'x-permission': 'self',
      description:
        'Checks in order: manual_only_mode, qr_invalid / qr_revoked, not_assigned_to_branch, already_clocked_in, branch_location_missing, gps_inaccurate, too_far (the last two only while attendance.gps_required is on). Warnings: late, no_shift_today, previous_record_closed.',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('ClockInRequest') },
      responses: {
        '200': {
          description: 'Replay within 120 s (Idempotent-Replayed: true)',
          ...json('AttendanceRecord'),
        },
        '201': { description: 'Created', ...json('AttendanceRecord') },
        '400': PROBLEM_RESPONSE,
        '409': PROBLEM_RESPONSE,
        '422': PROBLEM_RESPONSE,
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/me/attendance/clock-out': {
    post: {
      tags: ['attendance-self'],
      operationId: 'clockOut',
      summary: 'Clock out with the position, no QR (P5.ATT.03) — owner C10',
      'x-permission': 'self',
      description:
        'Closes the open record of today. A repeat within 120 s of the close answers 200 with the same record. Warning: early_leave.',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('ClockOutRequest') },
      responses: {
        '200': { description: 'OK', ...json('AttendanceRecord') },
        '400': PROBLEM_RESPONSE,
        '409': PROBLEM_RESPONSE,
        '422': PROBLEM_RESPONSE,
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/me/attendance': {
    get: {
      tags: ['attendance-self'],
      operationId: 'myAttendance',
      summary: 'My attendance and exceptions (P5.ATT.04)',
      'x-permission': 'self',
      parameters: [
        { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
      ],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items', 'exceptions'],
                properties: {
                  items: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/AttendanceRecord' },
                  },
                  exceptions: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/AttendanceException' },
                  },
                },
              },
            },
          },
        },
        '400': PROBLEM_RESPONSE,
        default: PROBLEM_RESPONSE,
      },
    },
  },
};

// add-leave-types task 2.11 — P2.LVT.01 – 04 as Part 2 v1.6 (OpenAPI 1.6.0) writes them; the writes
// are company master (company scope — API-PERM-07) and carry the CSRF header.
const LEAVE_TYPE_WRITE_RESPONSES = { '200': { description: 'OK', ...json('LeaveType') } };
const LEAVE_TYPE_PATHS = {
  '/leave-types': {
    get: {
      tags: ['leave'],
      operationId: 'leaveTypeList',
      summary: 'Leave types — any staff (P2.LVT.01)',
      'x-permission': 'any staff (read scope); include_archived=true -> leave_type.view+',
      parameters: [
        {
          name: 'status',
          in: 'query',
          schema: { type: 'array', items: { type: 'integer', enum: [0, 1] } },
          description: 'repeatable; default 1',
          style: 'form',
          explode: true,
        },
        { name: 'include_archived', in: 'query', schema: { type: 'boolean', default: false } },
      ],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items'],
                properties: {
                  items: { type: 'array', items: { $ref: '#/components/schemas/LeaveType' } },
                },
              },
            },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
    post: {
      tags: ['leave'],
      operationId: 'leaveTypeCreate',
      summary: 'Create a leave type (P2.LVT.02) — leave_type.create',
      'x-permission': 'leave_type.create (company master: company scope)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('LeaveTypeCreate') },
      responses: {
        '201': {
          description: 'Created',
          headers: { Location: { schema: { type: 'string' } } },
          ...json('LeaveType'),
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/leave-types/{id}': {
    patch: {
      tags: ['leave'],
      operationId: 'leaveTypeUpdate',
      summary: 'Update a leave type (P2.LVT.03) — leave_type.update',
      'x-permission': 'leave_type.update (company master: company scope)',
      parameters: [X_REQUESTED_WITH, ID_PARAMETER],
      requestBody: { required: true, ...json('LeaveTypeUpdate') },
      responses: { ...LEAVE_TYPE_WRITE_RESPONSES, default: PROBLEM_RESPONSE },
    },
  },
  '/leave-types/{id}/archive': {
    post: {
      tags: ['leave'],
      operationId: 'leaveTypeArchive',
      summary: 'Archive a leave type (P2.LVT.04) — leave_type.delete; 409 leave_type_in_use',
      'x-permission': 'leave_type.delete (company master: company scope)',
      parameters: [X_REQUESTED_WITH, ID_PARAMETER],
      responses: { ...LEAVE_TYPE_WRITE_RESPONSES, default: PROBLEM_RESPONSE },
    },
  },
};

// add-discount-codes task 2.13 — P4.DSC.01 – 07 and P4.SAL.08 / 09 as API Part 4 (OpenAPI Part 4) writes
// them; the writes are company master (company scope — API-PERM-07 · owner B7 a) and carry the CSRF header.
const DISCOUNT_CODE_OK = { '200': { description: 'OK', ...json('DiscountCode') } };
const SALE_OK = { '200': { description: 'OK', ...json('Sale') } };
const SALE_DISCOUNT_ACTORS =
  "self (performer · recorder of a PHONE_UNAVAILABLE proxy visit · creator of a visit-less sale · difference sale: also the original line's effective performer) | sale.finish_override (branch data)";
const itemsOf = (name: string, extra: Record<string, unknown> = {}, required = ['items']) => ({
  description: 'OK',
  content: {
    'application/json': {
      schema: {
        type: 'object',
        required,
        properties: {
          items: { type: 'array', items: { $ref: `#/components/schemas/${name}` } },
          ...extra,
        },
      },
    },
  },
});
const DISCOUNT_CODE_PATHS = {
  '/discount-codes': {
    get: {
      tags: ['discount-codes'],
      operationId: 'discountCodeList',
      summary: 'Discount codes with usage (P4.DSC.01) — D-PAY-04',
      'x-permission': 'discount.view+ (company master — read-only at branch scope)',
      parameters: [
        {
          name: 'status',
          in: 'query',
          schema: { type: 'array', items: { type: 'integer', enum: [0, 1] } },
          description: 'repeatable; default 1',
          style: 'form',
          explode: true,
        },
        { name: 'include_archived', in: 'query', schema: { type: 'boolean', default: false } },
        { name: 'is_public', in: 'query', schema: { type: 'boolean' } },
        { name: 'branch_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
        { name: 'q', in: 'query', schema: { type: 'string' } },
        { name: 'cursor', in: 'query', schema: { type: 'string' } },
        {
          name: 'limit',
          in: 'query',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
        },
      ],
      responses: {
        '200': itemsOf(
          'DiscountCode',
          { next_cursor: { type: ['string', 'null'] }, total: { type: ['integer', 'null'] } },
          ['items', 'next_cursor'],
        ),
        default: PROBLEM_RESPONSE,
      },
    },
    post: {
      tags: ['discount-codes'],
      operationId: 'discountCodeCreate',
      summary: 'Create a discount code (P4.DSC.03) — owner B7 a',
      'x-permission': 'discount.create (company master: company scope)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('DiscountCodeCreate') },
      responses: {
        '201': {
          description: 'Created',
          headers: { Location: { schema: { type: 'string' } } },
          ...json('DiscountCode'),
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/discount-codes/available': {
    get: {
      tags: ['discount-codes'],
      operationId: 'discountCodeAvailable',
      summary: 'Internal codes valid today at a branch — checkout list (P4.DSC.02) — AD-POS-09',
      'x-permission': 'any staff (read scope) — operational',
      parameters: [
        {
          name: 'branch_id',
          in: 'query',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
        { name: 'date', in: 'query', schema: { type: 'string', format: 'date' } },
      ],
      responses: { '200': itemsOf('AvailableCode'), default: PROBLEM_RESPONSE },
    },
  },
  '/discount-codes/{id}': {
    get: {
      tags: ['discount-codes'],
      operationId: 'discountCodeGet',
      summary: 'Discount code detail + usage (P4.DSC.04)',
      'x-permission': 'discount.view+ (company master)',
      parameters: [ID_PARAMETER],
      responses: { ...DISCOUNT_CODE_OK, default: PROBLEM_RESPONSE },
    },
    patch: {
      tags: ['discount-codes'],
      operationId: 'discountCodeUpdate',
      summary: 'Edit a discount code (P4.DSC.05)',
      'x-permission': 'discount.update (company master: company scope)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: true, ...json('DiscountCodeUpdate') },
      responses: { ...DISCOUNT_CODE_OK, default: PROBLEM_RESPONSE },
    },
  },
  '/discount-codes/{id}/archive': {
    post: {
      tags: ['discount-codes'],
      operationId: 'discountCodeArchive',
      summary: 'Archive (P4.DSC.06)',
      'x-permission': 'discount.delete (company master: company scope)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      responses: { ...DISCOUNT_CODE_OK, default: PROBLEM_RESPONSE },
    },
  },
  '/discount-codes/{id}/restore': {
    post: {
      tags: ['discount-codes'],
      operationId: 'discountCodeRestore',
      summary: 'Restore an archived code (P4.DSC.07)',
      'x-permission': 'discount.delete (company master: company scope)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      responses: { ...DISCOUNT_CODE_OK, default: PROBLEM_RESPONSE },
    },
  },
  '/sales/{id}/discount-code': {
    post: {
      tags: ['sales'],
      operationId: 'saleDiscountCodeApply',
      summary: 'Apply a discount code (P4.SAL.08) — D-PAY-04, AD-POS-09',
      'x-permission': SALE_DISCOUNT_ACTORS,
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: true, ...json('ApplyDiscountCode') },
      responses: { ...SALE_OK, default: PROBLEM_RESPONSE },
    },
    delete: {
      tags: ['sales'],
      operationId: 'saleDiscountCodeRemove',
      summary: 'Remove the applied discount code (P4.SAL.09)',
      'x-permission': SALE_DISCOUNT_ACTORS,
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      responses: { ...SALE_OK, default: PROBLEM_RESPONSE },
    },
  },
};

// add-price-override task 1.2 — P4.SAL.07 as OpenAPI Part 4 writes it.
const PRICE_OVERRIDE_PATHS = {
  '/sales/{id}/items/{item_id}/price': {
    post: {
      tags: ['sales'],
      operationId: 'saleItemPriceOverride',
      summary: 'Price override / reset (P4.SAL.07) — D-SVC-04/06, F-P4-03',
      'x-permission': 'sale.override_price (branch data)',
      parameters: [ID_PARAMETER, ITEM_ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: true, ...json('PriceOverrideRequest') },
      responses: { ...SALE_OK, default: PROBLEM_RESPONSE },
    },
  },
};

// add-settings-store task 3.12 — the settings reads P1.SET.01 / 02 / 05 as Part 1 v1.7 writes them.
const settingsOk = (schema: JsonSchema) => ({
  description: 'OK',
  content: { 'application/json': { schema } },
});
const SETTING_KEY_PARAMETER = {
  name: 'key',
  in: 'path',
  required: true,
  schema: { type: 'string', pattern: SETTING_KEY_PATTERN.source },
};
const SETTINGS_BRANCH_PARAMETER = {
  name: 'branch_id',
  in: 'query',
  schema: { type: 'string', format: 'uuid' },
};
const SETTINGS_PATHS = {
  '/settings': {
    get: {
      tags: ['settings'],
      operationId: 'listSettings',
      summary:
        'All setting definitions with company / branch / effective values — settings.view+ (P1.SET.01)',
      'x-permission':
        "settings.view+ (mixed: company values at any scope; branch_id must be covered by the caller's settings grant, else empty items)",
      parameters: [
        { name: 'module', in: 'query', schema: { type: 'string' } },
        SETTINGS_BRANCH_PARAMETER,
      ],
      responses: {
        '200': settingsOk({
          type: 'object',
          required: ['items'],
          properties: {
            items: { type: 'array', items: { $ref: '#/components/schemas/SettingView' } },
          },
        }),
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/settings/effective': {
    get: {
      tags: ['settings'],
      operationId: 'getEffectiveSettings',
      summary: 'Effective values of client-readable keys (P1.SET.02)',
      'x-permission': 'any staff',
      parameters: [
        SETTINGS_BRANCH_PARAMETER,
        {
          name: 'keys',
          in: 'query',
          schema: { type: 'array', items: { type: 'string' } },
          style: 'form',
          explode: false,
        },
      ],
      responses: {
        '200': settingsOk({
          type: 'object',
          required: ['values', 'as_of'],
          properties: {
            values: { type: 'object', additionalProperties: true },
            as_of: { type: 'string', format: 'date-time' },
          },
        }),
        default: PROBLEM_RESPONSE,
      },
    },
  },
  // P1.SET.03 / 04 — the request bodies are the input side of their schemas.
  '/settings/{key}': {
    parameters: [SETTING_KEY_PARAMETER],
    put: {
      tags: ['settings'],
      operationId: 'putSetting',
      summary: 'Set a company value or a branch override — settings.update (P1.SET.03)',
      'x-permission':
        'settings.update (mixed: no branch_id = company value -> company scope; branch_id = branch override -> that branch in scope)',
      requestBody: {
        required: true,
        content: {
          'application/json': { schema: { $ref: '#/components/schemas/SettingPutRequest' } },
        },
      },
      responses: {
        '200': {
          description: 'Saved (history row written by trigger; settings.changed emitted)',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/SettingView' } } },
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/settings/{key}/reset': {
    parameters: [SETTING_KEY_PARAMETER],
    post: {
      tags: ['settings'],
      operationId: 'resetSetting',
      summary:
        'Reset to the company value (branch) or to the default (company) — settings.update (P1.SET.04)',
      'x-permission': 'settings.update (mixed — as putSetting)',
      requestBody: {
        content: {
          'application/json': { schema: { $ref: '#/components/schemas/SettingResetRequest' } },
        },
      },
      responses: {
        '200': {
          description: 'Reset',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/SettingView' } } },
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/settings/{key}/history': {
    get: {
      tags: ['settings'],
      operationId: 'getSettingHistory',
      summary: 'Who changed it, when, old → new — settings.view+ (P1.SET.05)',
      'x-permission':
        'settings.view+ (mixed: company rows at any scope; branch rows for covered branches)',
      parameters: [
        SETTING_KEY_PARAMETER,
        SETTINGS_BRANCH_PARAMETER,
        { name: 'cursor', in: 'query', schema: { type: 'string' } },
        {
          name: 'limit',
          in: 'query',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
        },
      ],
      responses: {
        '200': settingsOk({
          type: 'object',
          required: ['items', 'next_cursor'],
          properties: {
            items: { type: 'array', items: { $ref: '#/components/schemas/SettingHistoryItem' } },
            next_cursor: { type: ['string', 'null'] },
          },
        }),
        default: PROBLEM_RESPONSE,
      },
    },
  },
  // P1.SYS.03 — the request body is the input side of maintenanceBodySchema (trimmed, empty → null).
  '/system/maintenance': {
    put: {
      tags: ['system'],
      operationId: 'setMaintenance',
      summary: 'Turn maintenance mode on / off — settings.update (P1.SYS.03)',
      'x-permission': 'settings.update (company master: company scope)',
      requestBody: {
        required: true,
        content: {
          'application/json': { schema: { $ref: '#/components/schemas/MaintenanceRequest' } },
        },
      },
      responses: {
        '200': {
          description: 'Updated',
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/SystemStatus' } },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
};

// add-customer-management task 3.13 — P3.CUS.01 and P3.CUS.03 – 09 as API Part 3 v1.2 and OpenAPI Part 3
// write them (owner CM1 – CM5); P3.CUS.02, the phone lookup, belongs to add-walkin-visit-checkout.
const CURSOR_PARAMETER = { name: 'cursor', in: 'query', schema: { type: 'string' } };
const LIMIT_PARAMETER = {
  name: 'limit',
  in: 'query',
  schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
};
const customerOk = { '200': { description: 'OK', ...json('Customer') } };
const CUSTOMER_PATHS = {
  '/customers': {
    get: {
      tags: ['customers'],
      operationId: 'customerList',
      summary: 'List / search customers (P3.CUS.01) — D-CUS-06/07, AD-CUS-01',
      'x-permission': 'customer.view+ (shared — any scope; statistics in the caller read scope)',
      parameters: [
        { name: 'q', in: 'query', schema: { type: 'string', maxLength: 255 } },
        {
          name: 'status',
          in: 'query',
          schema: { type: 'array', items: { type: 'integer', enum: [0, 1] } },
          description: 'Repeatable; default 1',
          style: 'form',
          explode: true,
        },
        { name: 'include_archived', in: 'query', schema: { type: 'boolean', default: false } },
        {
          name: 'sort',
          in: 'query',
          schema: { type: 'string', enum: ['-last_visit_at', 'name', '-created_at'] },
        },
        CURSOR_PARAMETER,
        LIMIT_PARAMETER,
      ],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items', 'next_cursor', 'total'],
                properties: {
                  items: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/CustomerListItem' },
                  },
                  next_cursor: { type: ['string', 'null'] },
                  total: { type: 'integer' },
                },
              },
            },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
    post: {
      tags: ['customers'],
      operationId: 'customerCreate',
      summary: 'Add a customer (P3.CUS.03)',
      'x-permission': 'customer.create (shared)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('CustomerCreate') },
      responses: {
        '201': {
          description: 'Created',
          headers: { Location: { schema: { type: 'string' } } },
          ...json('Customer'),
        },
        '409': {
          description:
            'already_exists { customer_id, status, archived } — the phone belongs to a customer',
          content: {
            'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/customers/{id}': {
    parameters: [ID_PARAMETER],
    get: {
      tags: ['customers'],
      operationId: 'customerGet',
      summary: 'Customer detail + statistics (P3.CUS.04) — AD-CUS-02, D-CUS-07/08/09',
      'x-permission': 'customer.view+ (shared; stats / upcoming in the caller read scope)',
      responses: { ...customerOk, default: PROBLEM_RESPONSE },
    },
    patch: {
      tags: ['customers'],
      operationId: 'customerUpdate',
      summary: 'Edit name / phone / notes (P3.CUS.05)',
      'x-permission': 'customer.update (shared)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('CustomerUpdate') },
      responses: {
        ...customerOk,
        '409': {
          description:
            'already_exists (phone taken) · conflict (expected_updated_at) · invalid_transition — archived customer (owner CM5)',
          content: {
            'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/customers/{id}/status': {
    parameters: [ID_PARAMETER],
    post: {
      tags: ['customers'],
      operationId: 'customerSetStatus',
      summary: 'Inactive / Active (P3.CUS.06)',
      'x-permission': 'customer.delete (shared)',
      parameters: [X_REQUESTED_WITH],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: schema(customerStatusSchema, 'input') } },
      },
      responses: {
        ...customerOk,
        '409': {
          description: 'invalid_transition — archived customer (owner CM5)',
          content: {
            'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/customers/{id}/archive': {
    parameters: [ID_PARAMETER],
    post: {
      tags: ['customers'],
      operationId: 'customerArchive',
      summary: 'Archive (soft delete) (P3.CUS.07)',
      'x-permission': 'customer.delete (shared)',
      parameters: [X_REQUESTED_WITH],
      requestBody: {
        required: false,
        content: { 'application/json': { schema: schema(customerArchiveSchema, 'input') } },
      },
      responses: {
        ...customerOk,
        '409': {
          description: 'customer_has_active_bookings { count } — BOOKED or STARTED bookings remain',
          content: {
            'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/customers/{id}/restore': {
    parameters: [ID_PARAMETER],
    post: {
      tags: ['customers'],
      operationId: 'customerRestore',
      summary: 'Restore an archived customer (P3.CUS.08)',
      'x-permission': 'customer.delete (shared)',
      parameters: [X_REQUESTED_WITH],
      responses: { ...customerOk, default: PROBLEM_RESPONSE },
    },
  },
  '/customers/{id}/timeline': {
    parameters: [ID_PARAMETER],
    get: {
      tags: ['customers'],
      operationId: 'customerTimeline',
      summary: 'Bookings and visits, newest first (P3.CUS.09) — read scope only',
      'x-permission': 'customer.view+ (shared)',
      parameters: [CURSOR_PARAMETER, LIMIT_PARAMETER],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items', 'next_cursor', 'total'],
                properties: {
                  items: { type: 'array', items: { $ref: '#/components/schemas/TimelineEntry' } },
                  next_cursor: { type: ['string', 'null'] },
                  total: { type: 'null' },
                },
              },
            },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
};

// add-attendance-records task 1.5 — P5.ATR.01 – 09 and P5.EXC.01 – 02 as OpenAPI Part 5 (1.2.0) writes them: the
// managers' side of attendance, `attendance.view⁺` / `create` / `update` / `resolve` (branch data). The routes come
// with A2 (the reads) and A3 – A5 (the writes and the resolution).
const ATTENDANCE_RECORD_PROBLEMS = {
  '400': PROBLEM_RESPONSE,
  '401': PROBLEM_RESPONSE,
  '403': PROBLEM_RESPONSE,
  '404': PROBLEM_RESPONSE,
  '409': PROBLEM_RESPONSE,
  '422': PROBLEM_RESPONSE,
  '423': PROBLEM_RESPONSE,
};
const ATTENDANCE_READ_PROBLEMS = {
  '400': PROBLEM_RESPONSE,
  '401': PROBLEM_RESPONSE,
  '403': PROBLEM_RESPONSE,
};
const ATTENDANCE_UUID_QUERY = (name: string, required = false) => ({
  name,
  in: 'query',
  ...(required ? { required: true } : {}),
  schema: { type: 'string', format: 'uuid' },
});
const ATTENDANCE_DATE_QUERY = (name: string, description?: string, required = false) => ({
  name,
  in: 'query',
  ...(required ? { required: true } : {}),
  schema: { type: 'string', format: 'date' },
  ...(description === undefined ? {} : { description }),
});
const ATTENDANCE_CODES_QUERY = (name: string, values: number[], description: string) => ({
  name,
  in: 'query',
  schema: { type: 'array', items: { type: 'integer', enum: values } },
  description,
  style: 'form',
  explode: true,
});
const ATTENDANCE_MANAGER_PATHS = {
  '/attendance/records': {
    get: {
      tags: ['attendance'],
      operationId: 'attendanceRecordList',
      summary: 'Attendance records (P5.ATR.01)',
      'x-permission': 'attendance.view+ (branch data — scope-filtered)',
      parameters: [
        ATTENDANCE_UUID_QUERY('branch_id'),
        ATTENDANCE_UUID_QUERY('employee_id'),
        ATTENDANCE_DATE_QUERY('from', 'Business date; default today'),
        ATTENDANCE_DATE_QUERY('to'),
        { name: 'method', in: 'query', schema: { type: 'integer', enum: [1, 2] } },
        {
          name: 'open',
          in: 'query',
          schema: { type: 'boolean' },
          description: 'true = still clocked in',
        },
        { name: 'include_voided', in: 'query', schema: { type: 'boolean' } },
        CURSOR_PARAMETER,
        LIMIT_PARAMETER,
      ],
      responses: {
        '200': { description: 'OK', ...json('AttendanceRecordPage') },
        ...ATTENDANCE_READ_PROBLEMS,
      },
    },
    post: {
      tags: ['attendance'],
      operationId: 'attendanceManualCreate',
      summary: 'Manual attendance (P5.ATR.03) — D-ATT-06, AD-ATT-02',
      'x-permission': 'attendance.create (branch data — body.branch_id)',
      description:
        '422 self_action (owner C11) / not_assigned_to_branch / clock_time_invalid · 409 attendance_overlap / already_clocked_in · 423 payroll_finalized. Covered ABSENT exceptions → VOID (warning absent_voided).',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('ManualAttendanceCreate') },
      responses: {
        '201': { description: 'Created', ...json('AttendanceRecord') },
        ...ATTENDANCE_RECORD_PROBLEMS,
      },
    },
  },
  '/attendance/records/{id}': {
    parameters: [ID_PARAMETER],
    get: {
      tags: ['attendance'],
      operationId: 'attendanceRecordGet',
      summary: 'Attendance record detail (P5.ATR.02)',
      'x-permission': 'attendance.view+ (branch data)',
      description:
        'Coordinates only for the employee and for attendance.update holders covering the branch (P5-RULE-13 privacy).',
      responses: {
        '200': { description: 'OK', ...json('AttendanceRecord') },
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
        '404': PROBLEM_RESPONSE,
      },
    },
    patch: {
      tags: ['attendance'],
      operationId: 'attendanceRecordCorrect',
      summary: 'Correct times (P5.ATR.05) — D-ATT-05, AD-ATT-04',
      'x-permission': 'attendance.update (branch data)',
      description:
        'Times only (wrong employee / branch = void + manual entry). 422 self_action / record_voided / clock_time_invalid · 423 payroll_finalized · 409 conflict / attendance_overlap / invalid_transition.',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('AttendanceCorrection') },
      responses: {
        '200': { description: 'OK', ...json('AttendanceRecord') },
        ...ATTENDANCE_RECORD_PROBLEMS,
      },
    },
  },
  '/attendance/records/{id}/clock-out': {
    parameters: [ID_PARAMETER],
    post: {
      tags: ['attendance'],
      operationId: 'attendanceManualClockOut',
      summary: 'Manual clock-out of an open record (P5.ATR.04) — D-ATT-04/06',
      'x-permission': 'attendance.create (branch data)',
      description:
        'clock_out_source 2 MANUAL; 409 not_clocked_in (already closed — use the correction); 422 self_action / clock_time_invalid / record_voided; 423 payroll_finalized.',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('ManualClockOut') },
      responses: {
        '200': { description: 'OK', ...json('AttendanceRecord') },
        ...ATTENDANCE_RECORD_PROBLEMS,
      },
    },
  },
  '/attendance/records/{id}/void': {
    parameters: [ID_PARAMETER],
    post: {
      tags: ['attendance'],
      operationId: 'attendanceRecordVoid',
      summary: 'Void a wrong record (P5.ATR.06) — DB Part 5 v1.1, owner G (a)',
      'x-permission': 'attendance.update (branch data)',
      description:
        'voided_at / voided_by_user_id / void_reason; its exceptions → VOID, ABSENT re-detected. 422 self_action · 423 payroll_finalized.',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('VoidRequest') },
      responses: {
        '200': { description: 'OK', ...json('AttendanceRecord') },
        ...ATTENDANCE_RECORD_PROBLEMS,
      },
    },
  },
  '/attendance/evidence': {
    get: {
      tags: ['attendance'],
      operationId: 'attendanceEvidence',
      summary: "Evidence panel — that day's visits (P5.ATR.07) — D-ATT-06",
      'x-permission': "attendance.view+ (branch data — the employee's branches in scope)",
      parameters: [
        ATTENDANCE_UUID_QUERY('employee_id', true),
        ATTENDANCE_DATE_QUERY('date', undefined, true),
      ],
      responses: {
        '200': { description: 'OK', ...json('AttendanceEvidence') },
        ...ATTENDANCE_READ_PROBLEMS,
        '404': PROBLEM_RESPONSE,
      },
    },
  },
  '/attendance/summary': {
    get: {
      tags: ['attendance'],
      operationId: 'attendanceSummary',
      summary: 'Monthly per-employee counts (P5.ATR.08) — AD-ATT-02/03',
      'x-permission': 'attendance.view+ (branch data — scope-filtered)',
      parameters: [
        ATTENDANCE_UUID_QUERY('branch_id'),
        {
          name: 'month',
          in: 'query',
          description: 'YYYY-MM (MMT); default the current month',
          schema: { type: 'string', pattern: '^[0-9]{4}-(0[1-9]|1[0-2])$' },
        },
        ATTENDANCE_UUID_QUERY('employee_id'),
      ],
      responses: {
        '200': { description: 'OK', ...json('AttendanceSummary') },
        ...ATTENDANCE_READ_PROBLEMS,
      },
    },
  },
  '/attendance/today': {
    get: {
      tags: ['attendance'],
      operationId: 'attendanceToday',
      summary: '"Who is in" today (P5.ATR.09)',
      'x-permission': 'attendance.view+ (branch data)',
      parameters: [ATTENDANCE_UUID_QUERY('branch_id', true)],
      responses: {
        '200': { description: 'OK', ...json('AttendanceToday') },
        ...ATTENDANCE_READ_PROBLEMS,
      },
    },
  },
  '/attendance/exceptions': {
    get: {
      tags: ['attendance'],
      operationId: 'attendanceExceptionList',
      summary: 'Exceptions board (P5.EXC.01) — AD-ATT-03',
      'x-permission': 'attendance.view+ (branch data — scope-filtered)',
      parameters: [
        ATTENDANCE_UUID_QUERY('branch_id'),
        ATTENDANCE_UUID_QUERY('employee_id'),
        ATTENDANCE_DATE_QUERY('from', 'Business date; default today'),
        ATTENDANCE_DATE_QUERY('to'),
        ATTENDANCE_CODES_QUERY(
          'type',
          [1, 2, 3, 4],
          'Repeatable · 1 LATE · 2 EARLY_LEAVE · 3 ABSENT · 4 INCOMPLETE (D-ATT-03)',
        ),
        ATTENDANCE_CODES_QUERY(
          'status',
          [0, 1, 2, 3, 4],
          'Repeatable; default 1 OPEN · 0 VOID · 1 OPEN · 2 EXCUSED · 3 CONFIRMED · 4 LEAVE (F-P5-05) — OPEN + CONFIRMED are deducted',
        ),
        CURSOR_PARAMETER,
        LIMIT_PARAMETER,
      ],
      responses: {
        '200': { description: 'OK', ...json('AttendanceExceptionPage') },
        ...ATTENDANCE_READ_PROBLEMS,
      },
    },
  },
  '/attendance/exceptions/{id}/resolve': {
    parameters: [ID_PARAMETER],
    post: {
      tags: ['attendance'],
      operationId: 'attendanceExceptionResolve',
      summary: 'Resolve an exception (P5.EXC.02) — F-P5-05, owner C11',
      'x-permission':
        'attendance.resolve (branch data — the exception branch) (+ leave.create for create_leave)',
      description:
        '400 reason_required (VOID / EXCUSED) · 422 self_action / leave_not_covering · 423 payroll_finalized · 409 already_exists (undo) · Part 2 leave errors for create_leave. status 1 = undo.',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('ExceptionResolveRequest') },
      responses: {
        '200': { description: 'OK', ...json('AttendanceException') },
        ...ATTENDANCE_RECORD_PROBLEMS,
      },
    },
  },
};

// add-leave-requests task 5.1 — P2.LV.01 – 09 as API Part 2 v1.6 and OpenAPI Part 2 1.6.0 write them (owner
// LR1 – LR6). Cancel, approve and reject carry their small bodies inline, and the affected-bookings answer is
// `{ items }`, as the contract does; every other body and answer is a component. The routes come with A2 – A4.
const LEAVE_STATUS_QUERY = {
  name: 'status',
  in: 'query',
  schema: { type: 'array', items: { type: 'integer', enum: [0, 1, 2, 3] } },
  description: 'repeatable',
  style: 'form',
  explode: true,
};
const LEAVE_DATE_QUERY = (name: string) => ({
  name,
  in: 'query',
  schema: { type: 'string', format: 'date' },
});
const LEAVE_OK = { '200': { description: 'OK', ...json('Leave') } };
const leaveNote = (member: string, extra: JsonSchema = {}) => ({
  type: 'object',
  properties: { [member]: { type: 'string', maxLength: 500, ...extra } },
});
const LEAVE_PATHS = {
  '/leaves': {
    get: {
      tags: ['leave'],
      operationId: 'leaveList',
      summary: 'Leaves in scope — approval inbox with status=1 (P2.LV.01) — leave.view+',
      'x-permission': 'leave.view+',
      parameters: [
        { name: 'branch_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
        { name: 'employee_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
        LEAVE_STATUS_QUERY,
        LEAVE_DATE_QUERY('from'),
        LEAVE_DATE_QUERY('to'),
        CURSOR_PARAMETER,
        LIMIT_PARAMETER,
      ],
      responses: { '200': { description: 'OK', ...json('LeavePage') }, default: PROBLEM_RESPONSE },
    },
    post: {
      tags: ['leave'],
      operationId: 'leaveCreate',
      summary: 'Request leave for self or on behalf (P2.LV.03) — D-LV-02..05',
      'x-permission': 'self | leave.create (on behalf)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('LeaveCreate') },
      responses: {
        '201': {
          description: 'Created',
          headers: { Location: { schema: { type: 'string' } } },
          ...json('Leave'),
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
  '/me/leaves': {
    get: {
      tags: ['leave'],
      operationId: 'myLeaves',
      summary: 'Own leave requests (P2.LV.02)',
      'x-permission': 'self',
      parameters: [LEAVE_STATUS_QUERY, CURSOR_PARAMETER, LIMIT_PARAMETER],
      responses: { '200': { description: 'OK', ...json('LeavePage') }, default: PROBLEM_RESPONSE },
    },
  },
  '/leaves/{id}': {
    get: {
      tags: ['leave'],
      operationId: 'leaveGet',
      summary: 'Leave detail (P2.LV.04)',
      'x-permission': 'requester | employee | leave.view+',
      parameters: [ID_PARAMETER],
      responses: { ...LEAVE_OK, default: PROBLEM_RESPONSE },
    },
    patch: {
      tags: ['leave'],
      operationId: 'leaveUpdate',
      summary: 'Edit while PENDING (P2.LV.05) — requester / employee or leave.update',
      'x-permission': 'requester | employee (PENDING) | leave.update',
      parameters: [X_REQUESTED_WITH, ID_PARAMETER],
      requestBody: { required: true, ...json('LeaveUpdate') },
      responses: { ...LEAVE_OK, default: PROBLEM_RESPONSE },
    },
  },
  '/leaves/{id}/cancel': {
    post: {
      tags: ['leave'],
      operationId: 'leaveCancel',
      summary:
        'Cancel (P2.LV.06) — leave.cancel policy: PENDING by its parties or leave.delete, APPROVED by leave.approve',
      'x-permission':
        'requester | employee (PENDING) | leave.delete (PENDING) | leave.approve (APPROVED)',
      parameters: [X_REQUESTED_WITH, ID_PARAMETER],
      requestBody: {
        required: false,
        content: { 'application/json': { schema: leaveNote('note') } },
      },
      responses: { ...LEAVE_OK, default: PROBLEM_RESPONSE },
    },
  },
  '/leaves/{id}/approve': {
    post: {
      tags: ['leave'],
      operationId: 'leaveApprove',
      summary: 'Approve (P2.LV.07) — leave.approve, not own request',
      'x-permission': 'leave.approve (not own)',
      parameters: [X_REQUESTED_WITH, ID_PARAMETER],
      requestBody: {
        required: false,
        content: { 'application/json': { schema: leaveNote('decision_note') } },
      },
      responses: { ...LEAVE_OK, default: PROBLEM_RESPONSE },
    },
  },
  '/leaves/{id}/reject': {
    post: {
      tags: ['leave'],
      operationId: 'leaveReject',
      summary: 'Reject with a note (P2.LV.08) — leave.approve, not own request',
      'x-permission': 'leave.approve (not own)',
      parameters: [X_REQUESTED_WITH, ID_PARAMETER],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              ...leaveNote('decision_note', { minLength: 1 }),
              required: ['decision_note'],
            },
          },
        },
      },
      responses: { ...LEAVE_OK, default: PROBLEM_RESPONSE },
    },
  },
  '/leaves/{id}/affected-bookings': {
    get: {
      tags: ['leave'],
      operationId: 'leaveAffectedBookings',
      summary: 'Bookings inside the leave period (P2.LV.09) — D-LV-04 / D-BKG-19',
      'x-permission': 'requester | employee | leave.view+',
      parameters: [ID_PARAMETER],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items'],
                properties: {
                  items: { type: 'array', items: { $ref: '#/components/schemas/AffectedBooking' } },
                },
              },
            },
          },
        },
        default: PROBLEM_RESPONSE,
      },
    },
  },
};

// add-booking-list task 3.4 — P3.BKG.01 `bookingList` as API Part 3 v1.4 and OpenAPI Part 3 1.2.0 write it: the
// management read for any booking code, branch scope-filtered; the `POST` of the same path is P3.BKG.04.
const BOOKING_LIST_PATHS = {
  '/bookings': {
    get: {
      tags: ['bookings'],
      operationId: 'bookingList',
      summary: 'Bookings list (P3.BKG.01) — AD-BKG-08',
      'x-permission': 'booking.view+ (branch scope-filtered)',
      parameters: [
        { name: 'branch_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
        { name: 'employee_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
        { name: 'customer_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
        {
          name: 'status',
          in: 'query',
          schema: { type: 'array', items: { type: 'integer', enum: [0, 1, 2, 3] } },
          description: 'Repeatable; 0 CANCELLED · 1 BOOKED · 2 STARTED · 3 COMPLETED (D-BKG-18)',
          style: 'form',
          explode: true,
        },
        {
          name: 'channel',
          in: 'query',
          schema: { type: 'array', items: { type: 'integer', enum: [1, 2] } },
          description: 'Repeatable; 1 ONLINE · 2 STAFF',
          style: 'form',
          explode: true,
        },
        {
          name: 'location_type',
          in: 'query',
          schema: { type: 'array', items: { type: 'integer', enum: [1, 2] } },
          description: 'Repeatable; 1 BRANCH (shop) · 2 HOME (D-BKG-22)',
          style: 'form',
          explode: true,
        },
        {
          name: 'from',
          in: 'query',
          schema: { type: 'string', format: 'date' },
          description: 'Business date; default today',
        },
        {
          name: 'to',
          in: 'query',
          schema: { type: 'string', format: 'date' },
          description: 'Business date; default today + window',
        },
        {
          name: 'q',
          in: 'query',
          schema: { type: 'string' },
          description: 'Customer name or phone',
        },
        {
          name: 'sort',
          in: 'query',
          schema: { type: 'string', enum: ['starts_at', '-starts_at'], default: 'starts_at' },
        },
        CURSOR_PARAMETER,
        LIMIT_PARAMETER,
      ],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items', 'next_cursor'],
                properties: {
                  items: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/BookingListItem' },
                  },
                  next_cursor: { type: ['string', 'null'] },
                  total: { type: ['integer', 'null'] },
                },
              },
            },
          },
        },
        '400': PROBLEM_RESPONSE,
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
      },
    },
  },
};

// add-global-search task 2.6 — P1.SYS.04 `globalSearch` as API Part 1 v1.12 writes it (owner GS-A / GS-C /
// GS-D): four groups, the customers and bookings items of Part 3 section 6, a group the caller may not see `[]`.
const SEARCH_PATHS = {
  '/search': {
    get: {
      tags: ['system'],
      operationId: 'globalSearch',
      summary: 'Global search grouped by type, within scope (P1.SYS.04)',
      'x-permission': 'any staff (read scope)',
      parameters: [
        {
          name: 'q',
          in: 'query',
          required: true,
          schema: { type: 'string', minLength: 2, maxLength: 100 },
        },
        {
          name: 'limit',
          in: 'query',
          schema: { type: 'integer', minimum: 1, maximum: 10, default: 5 },
          description: 'Per group',
        },
      ],
      responses: {
        '200': {
          description: 'OK — groups the caller may not see are empty arrays',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['customers', 'bookings', 'sales', 'employees'],
                properties: {
                  customers: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/CustomerSearchHit' },
                  },
                  bookings: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/BookingSearchHit' },
                  },
                  sales: { type: 'array', items: { $ref: '#/components/schemas/SaleSearchHit' } },
                  employees: { type: 'array', items: { $ref: '#/components/schemas/SearchHit' } },
                },
              },
            },
          },
        },
        '400': PROBLEM_RESPONSE,
        '401': PROBLEM_RESPONSE,
      },
    },
  },
};

// add-data-export task 3.7 - P8.EXP.01 - 04 (Part 8 `/exports`, `/exports/{id}`, `/exports/{id}/url`): the reads
// answer 404 for another user's export; the link answers 403 and 409 as design D6 says.
const EXPORT_PATHS = {
  '/exports': {
    post: {
      tags: ['exports'],
      operationId: 'exportCreate',
      summary: 'Export / poster (P8.EXP.01)',
      'x-permission':
        '@Staff() + export policy: data.export + the source read right (report, list); website.view+ or attendance_qr.view+ for a poster',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('ExportCreate') },
      responses: {
        '200': {
          description: 'CSV / XLSX of at most 5,000 rows, streamed, nothing stored',
          headers: {
            'Content-Disposition': {
              schema: { type: 'string' },
              description: 'attachment; filename="..."',
            },
          },
          content: {
            'text/csv': { schema: { type: 'string', format: 'binary' } },
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
              schema: { type: 'string', format: 'binary' },
            },
          },
        },
        '202': { description: 'Background export (job export.run)', ...json('Export') },
        '400': PROBLEM_RESPONSE,
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
        '422': PROBLEM_RESPONSE,
      },
    },
    get: {
      tags: ['exports'],
      operationId: 'exportList',
      summary: 'My exports (P8.EXP.02)',
      'x-permission': 'self',
      responses: {
        '200': {
          description: 'The live exports of the caller, newest first, at most 100',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items'],
                properties: {
                  items: { type: 'array', items: { $ref: '#/components/schemas/Export' } },
                },
              },
            },
          },
        },
        '401': PROBLEM_RESPONSE,
      },
    },
  },
  '/exports/{id}': {
    parameters: [ID_PARAMETER],
    get: {
      tags: ['exports'],
      operationId: 'exportGet',
      summary: 'Export status (P8.EXP.03)',
      'x-permission': 'self',
      responses: {
        '200': { description: 'OK', ...json('Export') },
        '401': PROBLEM_RESPONSE,
        '404': PROBLEM_RESPONSE,
      },
    },
  },
  '/exports/{id}/url': {
    parameters: [ID_PARAMETER],
    get: {
      tags: ['exports'],
      operationId: 'exportUrl',
      summary: 'Signed download URL of 5 minutes (P8.EXP.04)',
      'x-permission': 'self; data.export and the source read code are checked at every request',
      responses: {
        '200': { description: 'OK', ...json('SignedUrl') },
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
        '404': PROBLEM_RESPONSE,
        '409': PROBLEM_RESPONSE,
      },
    },
  },
};

// add-website-management task 6.6 — P8.WEB.01 – 12 as OpenAPI Part 8 lists them (the yaml's operation ids, parameters,
// bodies and answers; part8-website-parity.test.ts compares them).
const WEBSITE_PATHS = {
  '/website': {
    get: {
      tags: ['website'],
      operationId: 'websiteOverview',
      summary: 'Website overview (P8.WEB.01) — AD-WEB-02',
      'x-permission':
        "website.view+ (mixed — content readable at any scope; branches = the grant's)",
      responses: {
        '200': { description: 'OK', ...json('WebsiteOverview') },
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
      },
    },
  },
  '/website/content': {
    put: {
      tags: ['website'],
      operationId: 'websiteContentPut',
      summary: 'Save site content (P8.WEB.02) — 🔒 D-WEB-01, owner F7',
      'x-permission': 'website.update (company master — company scope)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('SiteContentWrite') },
      responses: {
        '200': { description: 'OK', ...json('SiteContent') },
        '400': PROBLEM_RESPONSE,
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
        '409': PROBLEM_RESPONSE,
        '422': PROBLEM_RESPONSE,
      },
    },
  },
  '/website/branches/{branch_id}/hours': {
    get: {
      tags: ['website'],
      operationId: 'websiteHoursGet',
      summary: 'Opening hours of a branch (P8.WEB.03)',
      'x-permission': 'website.view+ (branch data)',
      parameters: [
        {
          name: 'branch_id',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
      ],
      responses: {
        '200': { description: 'OK', ...json('BranchHoursWeek') },
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
        '404': PROBLEM_RESPONSE,
      },
    },
    put: {
      tags: ['website'],
      operationId: 'websiteHoursPut',
      summary: 'Save the opening-hours week (P8.WEB.04) — 🔒 D-WEB-04',
      'x-permission': 'website.update (branch data — the branch)',
      parameters: [
        {
          name: 'branch_id',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
        X_REQUESTED_WITH,
      ],
      requestBody: { required: true, ...json('BranchHoursWrite') },
      responses: {
        '200': { description: 'OK', ...json('BranchHoursWeek') },
        '400': PROBLEM_RESPONSE,
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
        '404': PROBLEM_RESPONSE,
        '409': PROBLEM_RESPONSE,
      },
    },
  },
  '/website/closures': {
    get: {
      tags: ['website'],
      operationId: 'websiteClosureList',
      summary: 'Temporary closures (P8.WEB.05)',
      'x-permission': 'website.view+ (branch data — scope-filtered)',
      parameters: [
        {
          name: 'branch_id',
          in: 'query',
          schema: { type: 'array', items: { type: 'string', format: 'uuid' } },
          style: 'form',
          explode: true,
        },
        { name: 'from', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'to', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'include_archived', in: 'query', schema: { type: 'boolean' } },
        { name: 'cursor', in: 'query', schema: { type: 'string' } },
        {
          name: 'limit',
          in: 'query',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
        },
      ],
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  items: { type: 'array', items: { $ref: '#/components/schemas/BranchClosure' } },
                  next_cursor: { type: ['string', 'null'] },
                  total: { type: ['integer', 'null'] },
                },
                required: ['items', 'next_cursor'],
              },
            },
          },
        },
        '400': PROBLEM_RESPONSE,
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
      },
    },
    post: {
      tags: ['website'],
      operationId: 'websiteClosureCreate',
      summary: 'Add a closure (P8.WEB.06) — 🔒 D-WEB-04, owner F8',
      'x-permission': 'website.update (branch data — body.branch_id)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: true, ...json('ClosureCreate') },
      responses: {
        '201': { description: 'Created', ...json('ClosureResult') },
        '400': PROBLEM_RESPONSE,
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
        '409': PROBLEM_RESPONSE,
        '422': PROBLEM_RESPONSE,
      },
    },
  },
  '/website/closures/{id}': {
    patch: {
      tags: ['website'],
      operationId: 'websiteClosureUpdate',
      summary: 'Edit a closure (P8.WEB.07)',
      'x-permission': 'website.update (branch data)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: true, ...json('ClosureUpdate') },
      responses: {
        '200': { description: 'OK', ...json('ClosureResult') },
        '400': PROBLEM_RESPONSE,
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
        '404': PROBLEM_RESPONSE,
        '409': PROBLEM_RESPONSE,
        '422': PROBLEM_RESPONSE,
      },
    },
  },
  '/website/closures/{id}/archive': {
    post: {
      tags: ['website'],
      operationId: 'websiteClosureArchive',
      summary: 'Delete (archive) a closure (P8.WEB.08)',
      'x-permission': 'website.update (branch data)',
      parameters: [ID_PARAMETER, X_REQUESTED_WITH],
      requestBody: { required: false, ...json('ArchiveRequest') },
      responses: {
        '200': { description: 'OK', ...json('BranchClosure') },
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
        '404': PROBLEM_RESPONSE,
        '422': PROBLEM_RESPONSE,
      },
    },
  },
  '/website/team': {
    get: {
      tags: ['website'],
      operationId: 'websiteTeam',
      summary: 'Team public profiles overview (P8.WEB.09)',
      'x-permission': 'website.view+ (company master read — any scope)',
      responses: {
        '200': {
          description: 'OK',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  items: { type: 'array', items: { $ref: '#/components/schemas/TeamProfile' } },
                },
                required: ['items'],
              },
            },
          },
        },
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
      },
    },
  },
  '/website/share-preview': {
    get: {
      tags: ['website'],
      operationId: 'websiteSharePreview',
      summary: 'Link-preview preview (P8.WEB.10) — AD-WEB-04',
      'x-permission': 'website.view+ (company master read)',
      parameters: [
        { name: 'locale', in: 'query', schema: { type: 'string', enum: ['my', 'en'] } },
        { name: 'path', in: 'query', schema: { type: 'string' } },
      ],
      responses: {
        '200': { description: 'OK', ...json('SharePreview') },
        '400': PROBLEM_RESPONSE,
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
        '404': PROBLEM_RESPONSE,
      },
    },
  },
  '/website/booking-qr/{branch_id}': {
    get: {
      tags: ['website'],
      operationId: 'websiteBookingQr',
      summary: 'Booking QR data (P8.WEB.11) — AD-QR-01, 🔒 D-WEB-02',
      'x-permission': 'website.view+ (branch data)',
      parameters: [
        {
          name: 'branch_id',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
      ],
      responses: {
        '200': { description: 'OK', ...json('BookingQr') },
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
        '404': PROBLEM_RESPONSE,
      },
    },
  },
  '/website/revalidate': {
    post: {
      tags: ['website'],
      operationId: 'websiteRevalidate',
      summary: 'Refresh the public site now (P8.WEB.12) — ADR-006',
      'x-permission': 'website.update (company master — company scope)',
      parameters: [X_REQUESTED_WITH],
      requestBody: { required: false, ...json('RevalidateRequest') },
      responses: {
        '202': {
          description: 'Accepted — background job queued (API-SHAPE-04)',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { queued_tags: { type: 'array', items: { type: 'string' } } },
                required: ['queued_tags'],
              },
            },
          },
        },
        '400': PROBLEM_RESPONSE,
        '401': PROBLEM_RESPONSE,
        '403': PROBLEM_RESPONSE,
      },
    },
  },
};

export function buildOpenApiDocument(version: string): JsonSchema {
  return {
    openapi: '3.1.0',
    info: { title: 'Point Barbershop API', version },
    servers: [{ url: '/api/v1' }],
    paths: {
      '/health': {
        get: {
          tags: ['system'],
          operationId: 'health',
          summary: 'Liveness — DB ping only, no details (P1.SYS.01)',
          'x-permission': 'public (liveness — no details)',
          security: [],
          responses: {
            '200': {
              description: 'OK',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Health' } } },
            },
            default: PROBLEM_RESPONSE,
          },
        },
      },
      // add-jobs-panel task 2.6 — P1.SYS.05 (Part 1 v1.9).
      '/system/jobs': {
        get: {
          tags: ['system'],
          operationId: 'systemJobs',
          summary:
            'Background job and backup status for the admin Jobs panel (P1.SYS.05) — settings.view+',
          'x-permission': 'settings.view+ with company scope',
          responses: {
            '200': { description: 'OK', ...json('SystemJobs') },
            '401': PROBLEM_RESPONSE,
            '403': PROBLEM_RESPONSE,
          },
        },
      },
      '/system/status': {
        get: {
          tags: ['system'],
          operationId: 'systemStatus',
          summary: 'Maintenance flag and server time — public (P1.SYS.02)',
          'x-permission': 'public (no session)',
          security: [],
          responses: {
            '200': {
              description: 'OK',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/SystemStatus' } },
              },
            },
            default: PROBLEM_RESPONSE,
          },
        },
      },
      ...BRANCH_PATHS,
      ...ATTENDANCE_OWN_PATHS,
      ...ATTENDANCE_QR_PATHS,
      ...ATTENDANCE_MANAGER_PATHS,
      // add-company-profile task 2.10 — P1.CO.01 / P1.CO.02 as Part 1 v1.7 lists them.
      '/company': {
        get: {
          tags: ['company'],
          operationId: 'getCompany',
          summary: 'Company info (P1.CO.01)',
          'x-permission': 'any staff',
          responses: {
            '200': { description: 'OK', ...json('Company') },
            '401': PROBLEM_RESPONSE,
          },
        },
        patch: {
          tags: ['company'],
          operationId: 'patchCompany',
          summary: 'Update company info — company.update (P1.CO.02)',
          'x-permission': 'company.update (company master: company scope)',
          parameters: [X_REQUESTED_WITH],
          requestBody: { required: true, ...json('CompanyUpdate') },
          responses: {
            '200': { description: 'Updated (enqueues site.content_changed)', ...json('Company') },
            '400': PROBLEM_RESPONSE,
            '401': PROBLEM_RESPONSE,
            '403': PROBLEM_RESPONSE,
            '409': PROBLEM_RESPONSE,
            '422': PROBLEM_RESPONSE,
          },
        },
      },
      ...SETTINGS_PATHS,
      ...CANCEL_REASON_PATHS,
      ...COMMISSION_PATHS,
      ...CUSTOMER_PATHS,
      ...BOOKING_LIST_PATHS,
      ...SEARCH_PATHS,
      ...LEAVE_TYPE_PATHS,
      ...LEAVE_PATHS,
      ...TRANSFER_PATHS,
      ...PAYROLL_RUN_PATHS,
      ...COUNT_PATHS,
      ...PURCHASE_PATHS,
      ...CATALOGUE_PATHS,
      ...REPORT_PATHS,
      ...DASHBOARD_PATHS,
      ...DISCOUNT_CODE_PATHS,
      ...PRICE_OVERRIDE_PATHS,
      ...EXPORT_PATHS,
      ...WEBSITE_PATHS,
    },
    components: {
      schemas: {
        BranchAssignment: schema(branchAssignmentSchema),
        BranchSummary: schema(branchSummarySchema),
        Grant: schema(grantSchema),
        Health: schema(healthSchema),
        MeResponse: schema(meResponseSchema),
        Problem: schema(problemSchema),
        SystemStatus: schema(systemStatusSchema),
        // add-jobs-panel task 2.6 — P1.SYS.05.
        SystemJobs: schema(systemJobsSchema),
        // add-company-profile tasks 1.5 / 2.10 — P1.CO.01 / P1.CO.02.
        // add-data-import task 1.4 - P8.IMP.03 - 10 (Part 8); the paths come with the controller (PR 3).
        ImportCreate: schema(importCreateSchema, 'input'),
        ImportJob: schema(importJobSchema),
        ImportMapping: schema(importMappingSchema, 'input'),
        ImportOptions: schema(importOptionsSchema, 'input'),
        ImportRow: schema(importRowSchema),
        // add-website-management task 6.6 — P8.WEB.01 – 12.
        SiteContent: schema(siteContentSchema),
        SiteContentWrite: schema(siteContentWriteSchema, 'input'),
        WebsiteOverview: schema(websiteOverviewSchema),
        BranchHoursWeek: schema(branchHoursWeekSchema),
        BranchHoursWrite: schema(branchHoursWriteSchema, 'input'),
        BranchClosure: schema(branchClosureSchema),
        ClosureCreate: schema(closureCreateSchema, 'input'),
        ClosureUpdate: schema(closureUpdateSchema, 'input'),
        ArchiveRequest: schema(archiveRequestSchema, 'input'),
        AffectedBooking: schema(affectedBookingSchema),
        ClosureResult: schema(closureResultSchema),
        TeamProfile: schema(teamProfileSchema),
        SharePreview: schema(sharePreviewSchema),
        BookingQr: schema(bookingQrSchema),
        RevalidateRequest: schema(revalidateRequestSchema, 'input'),
        Company: schema(companySchema),
        CompanyUpdate: schema(companyUpdateSchema),
        SocialLinks: schema(socialLinksSchema),
        // add-settings-store task 1.7 — P1.SET.01 – 05.
        SettingDefinition: schema(settingDefinitionSchema),
        SettingHistoryItem: schema(settingHistoryItemSchema),
        SettingView: schema(settingViewSchema),
        // add-settings-store tasks 3.12 / 4.1 — the inline bodies of putSetting, resetSetting and
        // setMaintenance.
        SettingPutRequest: schema(settingPutBodySchema, 'input'),
        SettingResetRequest: schema(settingResetBodySchema, 'input'),
        MaintenanceRequest: schema(maintenanceBodySchema, 'input'),
        // add-walkin-visit-checkout tasks 2.2 – 2.5 — the response DTOs of Parts 2 / 3 / 4; their
        // endpoints are added with the controllers of this change.
        CommissionEstimate: schema(commissionEstimateSchema),
        CustomerLookup: schema(customerLookupSchema),
        // add-customer-management task 1.7 — the Part 3 v1.2 customer DTOs, bodies and 409 contexts;
        // task 3.13 adds their paths.
        Customer: schema(customerSchema),
        CustomerCreate: schema(customerCreateSchema, 'input'),
        CustomerListItem: schema(customerListItemSchema),
        // add-global-search task 2.6 — the four result items of P1.SYS.04 (API Part 1 v1.12).
        CustomerSearchHit: schema(customerSearchHitSchema),
        BookingSearchHit: schema(bookingSearchHitSchema),
        // add-booking-list task 3.4 — P3.BKG.01 (OpenAPI Part 3 1.2.0).
        BookingListItem: schema(bookingListItemSchema),
        SaleSearchHit: schema(saleSearchHitSchema),
        SearchHit: schema(searchHitSchema),
        CustomerStats: schema(customerStatsSchema),
        CustomerUpdate: schema(customerUpdateSchema, 'input'),
        TimelineEntry: schema(timelineEntrySchema),
        AlreadyExistsContext: schema(alreadyExistsContextSchema),
        ActiveBookingsContext: schema(activeBookingsContextSchema),
        DiscountRequest: schema(discountRequestSchema),
        // add-discount-codes task 2.13 — P4.DSC.01 – 07 and the body of P4.SAL.08.
        DiscountCode: schema(discountCodeSchema),
        DiscountCodeCreate: schema(discountCodeCreateSchema, 'input'),
        DiscountCodeUpdate: schema(discountCodeUpdateSchema, 'input'),
        AvailableCode: schema(availableCodeSchema),
        ApplyDiscountCode: schema(applyCodeBodySchema, 'input'),
        // add-price-override task 1.2 — the body of P4.SAL.07.
        PriceOverrideRequest: schema(priceOverrideRequestSchema, 'input'),
        DurationRange: schema(durationRangeSchema),
        // add-payment-collector-picker task 1.2 — P4.SAL.14 / P4.PAY.04 (Part 4 v1.3).
        Collector: schema(collectorSchema),
        PaymentCollectorChange: schema(paymentCollectorChangeSchema, 'input'),
        Payment: schema(paymentSchema),
        PaymentMethod: schema(paymentMethodSchema),
        // add-payment-methods-admin task 1.5 — the request bodies of P4.PMT.02 / 03; their paths come
        // with the controller (A2 – A4).
        PaymentMethodCreate: schema(paymentMethodCreateSchema, 'input'),
        PaymentMethodUpdate: schema(paymentMethodUpdateSchema, 'input'),
        Category: schema(serviceCategorySchema),
        Quote: schema(quoteSchema),
        QuoteItem: schema(quoteItemSchema),
        ReceiptLine: schema(receiptLineSchema),
        ReceiptListItem: schema(receiptListItemSchema),
        ReceiptLookup: schema(receiptLookupSchema),
        ReceiptView: schema(receiptViewSchema),
        Refund: schema(refundSchema),
        RefundCreate: schema(refundCreateSchema, 'input'),
        RefundItem: schema(refundItemSchema),
        RefundItemCreate: schema(refundItemCreateSchema, 'input'),
        RefundListItem: schema(refundListItemSchema),
        RefundSummary: schema(refundSummarySchema),
        RequestLookup: schema(requestLookupSchema),
        Sale: schema(saleSchema),
        SaleActions: schema(saleActionsSchema),
        SaleAdjustment: schema(saleAdjustmentSchema),
        SaleDiscount: schema(saleDiscountSchema),
        SaleItem: schema(saleItemSchema),
        ServiceListItem: schema(serviceListItemSchema),
        UpcomingBooking: schema(upcomingBookingSchema),
        Visit: schema(visitSchema),
        VisitListItem: schema(visitListItemSchema),
        Warning: schema(warningSchema),
        // add-branch-management tasks 1.7 / 3.12 — P1.BR.02 – 05 (Part 1 v1.7 · owner BR1 – BR3).
        Branch: schema(branchSchema),
        BranchCreate: schema(branchCreateSchema),
        BranchUpdate: schema(branchUpdateSchema),
        BranchStatusRequest: schema(branchStatusSchema),
        BranchInUseContext: schema(branchInUseContextSchema),
        // add-attachments-upload task 1.5 - P8.ATT.01 - 05 (Part 8); the paths come with the controllers (PR 3).
        Attachment: schema(attachmentSchema),
        AttachmentUpload: schema(attachmentUploadSchema, 'input'),
        RemoveRequest: schema(removeRequestSchema, 'input'),
        SignedUrl: schema(signedUrlSchema),
        // add-employee-documents task 1.7 - P8.DOC.02 (Part 8 v1.4); the paths come with the controller (PR 4).
        DocumentAttach: schema(documentAttachSchema, 'input'),
        // add-data-export task 1.3 - P8.EXP.01 - 04 (Part 8); the paths are in EXPORT_PATHS.
        Export: schema(exportSchema),
        ExportCreate: schema(exportCreateSchema, 'input'),
        // add-booking-cancel-reasons A2 — P3.CRS.01 / 02 (Part 3 §11 `CancelReason`).
        CancelReason: schema(cancelReasonSchema),
        CancelReasonCreate: schema(cancelReasonCreateSchema, 'input'),
        // A3 — P3.CRS.03 / 05 request bodies.
        CancelReasonUpdate: schema(cancelReasonUpdateSchema, 'input'),
        CancelReasonOrder: schema(cancelReasonOrderSchema, 'input'),
        // add-leave-types task 2.11 — P2.LVT.01 – 04 (Part 2 v1.6 · OpenAPI 1.6.0 · owner LT1).
        LeaveType: schema(leaveTypeSchema),
        LeaveTypeCreate: schema(leaveTypeCreateSchema),
        LeaveTypeUpdate: schema(leaveTypeUpdateSchema),
        // add-leave-requests task 5.1 — P2.LV.01 – 09 (Part 2 v1.6 · OpenAPI 1.6.0 · owner LR1 – LR6).
        AffectedBooking: schema(leaveAffectedBookingSchema),
        Leave: schema(leaveSchema),
        LeaveCreate: schema(leaveCreateSchema),
        LeavePage: schema(leavePageSchema),
        LeaveUpdate: schema(leaveUpdateSchema),
        // add-service-catalogue task 2.1 — the request bodies of P2.CAT.02 / 03 and P2.SVC.02 / 04
        // (Part 2 v1.6); their paths are added with the endpoints.
        CategoryCreate: schema(categoryCreateSchema, 'input'),
        CategoryUpdate: schema(categoryUpdateSchema, 'input'),
        ServiceBranch: schema(serviceBranchSchema),
        ServiceCreate: schema(serviceCreateSchema, 'input'),
        ServiceUpdate: schema(serviceUpdateSchema, 'input'),
        // add-service-catalogue task 3.5 — P2.SVC.03; add-option-services task 1.3 — the option schemas.
        OptionValue: schema(optionValueSchema),
        OptionGroup: schema(optionGroupSchema),
        Variant: schema(variantSchema),
        // add-employee-management task 1.7 — the Part 1 v1.8 employee DTOs and bodies (EM2); their
        // paths are added with the endpoints. `Warning` is the one shared schema.
        Employee: schema(employeeSchema),
        EmployeeCreate: schema(employeeCreateSchema, 'input'),
        EmployeeListItem: schema(employeeListItemSchema),
        EmployeeUpdate: schema(employeeUpdateSchema, 'input'),
        RoleAssignment: schema(roleAssignmentSchema),
        // add-role-permission-matrix task 1.3 — P1.PERM.01 · P1.RL.01 – 06 · P1.EMP.11 / 11b (Part 1 v1.13);
        // their paths are added with the endpoints (task 6.4).
        Permission: schema(permissionSchema),
        Role: schema(roleSchema),
        RoleAssignRequest: schema(roleAssignSchema, 'input'),
        RoleCreate: schema(roleCreateSchema, 'input'),
        RolePermissionsRequest: schema(rolePermissionsSchema, 'input'),
        RoleRevokeRequest: schema(roleRevokeSchema, 'input'),
        RoleUpdate: schema(roleUpdateSchema, 'input'),
        Session: schema(sessionSchema),
        UserAccess: schema(userAccessSchema),
        EmployeeStatusRequest: schema(employeeStatusSchema, 'input'),
        BranchAssignRequest: schema(branchAssignSchema, 'input'),
        BranchEndRequest: schema(branchEndSchema, 'input'),
        PublicRatingRequest: schema(publicRatingSchema, 'input'),
        RevokeAllRequest: schema(revokeAllSchema, 'input'),
        OptionsView: schema(optionsViewSchema),
        OptionsSet: schema(optionsSetSchema, 'input'),
        VariantCell: schema(variantCellSchema),
        // add-service-prices task 2.1 — the price grid of P2.PRC.01 – 05 (paths come with the controller).
        PriceCell: schema(priceCellSchema),
        PriceGrid: schema(priceGridSchema),
        PriceGridWrite: schema(priceGridWriteSchema, 'input'),
        PriceRow: schema(priceRowSchema),
        PriceRowPage: schema(priceRowPageSchema),
        Service: schema(serviceSchema),
        // add-salaries-pay-tab task 1.5 — P5.EPY.03 – 05 and P5.CAT.02 / 03 (Part 5 §5 · §6); the paths come
        // with the controllers (A2 – A5). `SalaryEnd` joins after the locked OpenAPI edit (proposal edit 2).
        SalaryCreate: schema(salarySetSchema, 'input'),
        ReasonBody: schema(salaryReasonBodySchema, 'input'),
        AllocationSharesRequest: schema(allocationSharesSchema, 'input'),
        PayrollCategoryCreate: schema(payrollCategoryCreateSchema, 'input'),
        PayrollCategoryUpdate: schema(payrollCategoryUpdateSchema, 'input'),
        // add-receivables task 1.6 — P5.RCV.01 – 08 (Part 5 §8); the paths come with the controllers (A2 – A4).
        Receivable: schema(receivableSchema),
        ReceivableCreate: schema(receivableCreateSchema, 'input'),
        ReceivableUpdate: schema(receivableUpdateSchema, 'input'),
        RepaymentCreate: schema(repaymentCreateSchema, 'input'),
        OutstandingItem: schema(outstandingItemSchema),
        // add-payroll-runs task 1.11 — P5.RUN.01 – 10, 15 (Part 5 §9); the paths come with the controllers (A2 – A6).
        PayrollRunCreate: schema(payrollRunCreateSchema, 'input'),
        PayrollLineCreate: schema(payrollLineCreateSchema, 'input'),
        PayrollLineUpdate: schema(payrollLineUpdateSchema, 'input'),
        AttendanceItemOverride: schema(payrollItemOverrideSchema, 'input'),
        RunTotals: schema(payrollRunTotalsSchema),
        PayrollRunListItem: schema(payrollRunListItemSchema),
        PayrollRun: schema(payrollRunSchema),
        PayrollEntryListItem: schema(payrollEntryListItemSchema),
        PayrollLine: schema(payrollLineSchema),
        PayrollAttendanceItem: schema(payrollAttendanceItemSchema),
        CommissionLine: schema(commissionLineSchema),
        CommissionResult: schema(commissionResultSchema),
        PayrollEntry: schema(payrollEntrySchema),
        // add-cash-outs-returns task 2.2 — P7.CSO.01 – 06 · P7.CRT.01 – 03 (Part 7 §3); the paths come with the controllers.
        CashOutCreate: schema(cashOutCreateSchema, 'input'),
        CashOutUpdate: schema(cashOutUpdateSchema, 'input'),
        CashReturn: schema(cashReturnSchema),
        CashReturnCreate: schema(cashReturnCreateSchema, 'input'),
        CashOutListItem: schema(cashOutListItemSchema),
        CashOut: schema(cashOutSchema),
        CashOutReduced: schema(cashOutReducedSchema),
        // add-sale-adjustments task 1.5 — the request bodies of P4.ADJ.01, P4.SAL.12, P4.SAL.13 and
        // P4.PAY.07; their paths are added with the endpoints (PRs A2 – A8).
        AdjustmentCreate: schema(saleAdjustmentCreateSchema, 'input'),
        CustomerCorrectionRequest: schema(customerCorrectionSchema, 'input'),
        DifferenceSaleRequest: schema(differenceSaleSchema, 'input'),
        PaymentReferenceCorrectRequest: schema(referenceCorrectionSchema, 'input'),
        // add-attendance-clock task 1.5 — P5.ATT.01 – 04 and P5.QR.01 – 03 (Part 5 §10 / §13); the QR
        // paths come with A2, the own-clock paths with A3 and A4.
        AttendanceException: schema(attendanceExceptionSchema),
        AttendanceQr: schema(attendanceQrSchema),
        AttendanceQrRevokeRequest: schema(attendanceQrRevokeSchema, 'input'),
        AttendanceRecord: schema(attendanceRecordSchema),
        AttendanceStatus: schema(attendanceStatusSchema),
        ClockInRequest: schema(clockInSchema, 'input'),
        ClockOutRequest: schema(clockOutSchema, 'input'),
        // add-attendance-records task 1.5 — P5.ATR.01 – 09 and P5.EXC.01 – 02 (Part 5 §10 / §11); the routes
        // come with A2 (the reads) and A3 – A5.
        AttendanceCorrection: schema(correctionSchema, 'input'),
        AttendanceEvidence: schema(attendanceEvidenceSchema),
        AttendanceExceptionPage: schema(attendanceExceptionPageSchema),
        AttendanceRecordListItem: schema(attendanceRecordListItemSchema),
        AttendanceRecordPage: schema(attendanceRecordPageSchema),
        AttendanceSummary: schema(attendanceSummarySchema),
        AttendanceSummaryItem: schema(attendanceSummaryItemSchema),
        AttendanceToday: schema(attendanceTodaySchema),
        ExceptionResolveRequest: schema(resolveSchema, 'input'),
        ManualAttendanceCreate: schema(manualAttendanceSchema, 'input'),
        ManualClockOut: schema(manualClockOutSchema, 'input'),
        TodayAttendanceItem: schema(todayAttendanceItemSchema),
        VoidRequest: schema(voidSchema, 'input'),
        // add-reports-sales task 1.3 / 1.12 — P8.RPT.01 – .07 (Part 8 §12): the result shapes.
        Metric: schema(metricSchema),
        // add-dashboards task 1.6 — the four dashboard DTOs (Part 8 §18).
        DashboardOverview: schema(dashboardOverviewSchema),
        AttentionItem: schema(attentionItemSchema),
        MyDashboard: schema(myDashboardSchema),
        ApprovalCounts: schema(approvalCountsSchema),
        ReportCatalogItem: schema(reportCatalogItemSchema),
        ReportResult: schema(reportResultSchema),
        ReportTable: schema(reportTableSchema),

        // add-daily-closing tasks 1.5 / 1.6 — P7.CLS.01 – 05 (Part 7 §14) and P4.PAY.01; the paths come
        // with the controllers (A3 – A5).
        ClosingDraft: schema(closingDraftSchema, 'input'),
        ClosingClose: schema(closingCloseSchema, 'input'),
        DailyClosing: schema(dailyClosingSchema),
        ClosingListItem: schema(closingListItemSchema),
        VerificationItem: schema(verificationItemSchema),
        OpenSale: schema(openSaleSchema),
        CashRefundLine: schema(cashRefundLineSchema),
        PaymentListItem: schema(paymentListItemSchema),
        // add-commission-plans task 1.6 — P5.COM / P5.CPA / P5.CMS (Part 5 §2 – §4); the paths come with the controllers (A2 – A6).
        CommissionPlan: schema(commissionPlanSchema),
        CommissionPlanCreate: schema(commissionPlanCreateSchema, 'input'),
        CommissionPlanUpdate: schema(commissionPlanUpdateSchema, 'input'),
        CommissionPlanNewVersion: schema(commissionPlanNewVersionSchema, 'input'),
        PlanAssignment: schema(planAssignmentSchema),
        PlanAssignmentCreate: schema(planAssignmentCreateSchema, 'input'),
        PlanAssignmentUpdate: schema(planAssignmentUpdateSchema, 'input'),
        CommissionPreviewItem: schema(commissionPreviewItemSchema),
        MyEarnings: schema(myEarningsSchema),
        // add-stock-transfers task 4.6 — P6.TRF.01 – 09 (Part 6 §14 · OpenAPI Part 6 1.2.0).
        StockTransfer: schema(stockTransferSchema),
        StockTransferWithWarnings: schema(stockTransferWithWarningsSchema),
        TransferListItem: schema(transferListItemSchema),
        TransferCreate: schema(transferCreateSchema, 'input'),
        TransferUpdate: schema(transferUpdateSchema, 'input'),
        TransferItemsReplace: schema(transferItemsReplaceSchema, 'input'),
        TransferReceive: schema(transferReceiveSchema, 'input'),
        // add-stock-counts task 4.5 — P6.CNT.01 – 08 (Part 6 §14 · OpenAPI Part 6 1.2.0).
        StockCount: schema(stockCountSchema),
        StockCountWithWarnings: schema(stockCountWithWarningsSchema),
        StockCountListItem: schema(stockCountListItemSchema),
        CountCreate: schema(countCreateSchema, 'input'),
        CountItemsUpdate: schema(countItemsUpdateSchema, 'input'),
        CountItemAdd: schema(countItemAddSchema, 'input'),
        CountReview: schema(countReviewSchema),
        // add-product-catalogue task 6.4 — P6.CAT / P6.PRD / P6.SUP / P6.RSN (Part 6 §2 – §5 · OpenAPI Part 6).
        ProductCategory: schema(productCategorySchema),
        ProductCategoryCreate: schema(productCategoryCreateSchema, 'input'),
        ProductCategoryUpdate: schema(productCategoryUpdateSchema, 'input'),
        BranchStockSummary: schema(branchStockSummarySchema),
        ProductListItem: schema(productListItemSchema),
        Product: schema(productSchema),
        ProductCreate: schema(productCreateSchema, 'input'),
        ProductUpdate: schema(productUpdateSchema, 'input'),
        Supplier: schema(supplierSchema),
        SupplierCreate: schema(supplierCreateSchema, 'input'),
        SupplierUpdate: schema(supplierUpdateSchema, 'input'),
        AdjustmentReason: schema(adjustmentReasonSchema),
        AdjustmentReasonCreate: schema(adjustmentReasonCreateSchema, 'input'),
        // add-purchases task 4.8 — P6.PUR.01 – 08 and P6.SUP.02 (Part 6 §14 · OpenAPI Part 6 1.2.0).
        SupplierPick: schema(supplierPickSchema),
        Purchase: schema(purchaseSchema),
        PurchaseListItem: schema(purchaseListItemSchema),
        PurchaseCreate: schema(purchaseCreateSchema, 'input'),
        PurchaseUpdate: schema(purchaseUpdateSchema, 'input'),
        PurchaseItemsReplace: schema(purchaseItemsReplaceSchema, 'input'),
        PurchasePost: schema(purchasePostSchema, 'input'),
      },
    },
  };
}
