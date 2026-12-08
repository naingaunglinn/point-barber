import { describe, expect, it } from 'vitest';

import {
  FINANCE_ATTACHMENTS_MAX,
  FINANCE_DESCRIPTION_MAX,
  FINANCE_REASON_MAX,
  MAX_SOCKETS_PER_SESSION,
  MONEY_ROW_AMOUNT_MAX,
  PUBLIC_ARRAY_MAX,
  PUBLIC_OPTIONS_MAX_ROWS,
  RT_COALESCE_MS,
  RT_MAX_MESSAGE_BYTES,
  RT_RECONNECT_DELAY_MAX_MS,
  RT_RECONNECT_DELAY_MS,
  RT_RECONNECT_RANDOMIZATION,
  RT_SAFETY_NET_MS,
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

// add-realtime-gateway task 1.6 — RT-1 ★, RT-2 = A, RT-3 = A, RT-4 ★: the socket's fixed numbers.
describe('realtime limits', () => {
  it('holds the owner and ★ numbers of the change', () => {
    expect(MAX_SOCKETS_PER_SESSION).toBe(10);
    expect(RT_MAX_MESSAGE_BYTES).toBe(1_024);
    expect(RT_RECONNECT_DELAY_MS).toBe(1_000);
    expect(RT_RECONNECT_DELAY_MAX_MS).toBe(30_000);
    expect(RT_RECONNECT_RANDOMIZATION).toBe(0.5);
    expect(RT_COALESCE_MS).toBe(1_000);
    expect(RT_SAFETY_NET_MS).toBe(300_000);
  });
});

// add-public-booking-modal task 1.3 — owner PB7 ★ · design D3.
describe('website booking limits', () => {
  it('bounds the website lists at 100 and the options reads at 1,000 rows', () => {
    expect(PUBLIC_ARRAY_MAX).toBe(100);
    expect(PUBLIC_OPTIONS_MAX_ROWS).toBe(1_000);
  });
});
