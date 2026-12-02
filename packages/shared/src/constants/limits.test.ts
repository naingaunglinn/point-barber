import { describe, expect, it } from 'vitest';

import {
  FINANCE_ATTACHMENTS_MAX,
  FINANCE_DESCRIPTION_MAX,
  FINANCE_REASON_MAX,
  MONEY_ROW_AMOUNT_MAX,
  SESSION_REQUEST_LIMIT,
  SESSION_REQUEST_WINDOW_SECONDS,
} from './limits.js';

// add-staging-deploy task 2.3 — the per-session cap of API-LIM-03: 600 requests per 60 seconds.
describe('fixed limits', () => {
  it('caps a session at 600 requests per minute', () => {
    expect(SESSION_REQUEST_LIMIT).toBe(600);
    expect(SESSION_REQUEST_WINDOW_SECONDS).toBe(60);
  });
});

// add-expenses-incomes task 1.3 — OpenAPI Part 7 `ExpenseCreate` / `IncomeCreate` / `ReasonBody`.
describe('finance row limits', () => {
  it('holds the four numbers of OpenAPI Part 7', () => {
    expect(MONEY_ROW_AMOUNT_MAX).toBe(1_000_000_000);
    expect(FINANCE_DESCRIPTION_MAX).toBe(2_000);
    expect(FINANCE_REASON_MAX).toBe(1_000);
    expect(FINANCE_ATTACHMENTS_MAX).toBe(10);
  });
});
