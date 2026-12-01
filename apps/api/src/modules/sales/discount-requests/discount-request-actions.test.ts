import { describe, expect, it } from 'vitest';

import {
  DISCOUNT_REQUEST_APPROVE,
  DISCOUNT_REQUEST_CANCEL,
  DISCOUNT_REQUEST_CREATE,
  DISCOUNT_REQUEST_REJECT,
  DISCOUNT_REQUEST_REMOVE,
} from './discount-request-actions.js';

// add-discount-requests task 1.1 — the five audit actions (P4-RULE-21).
describe('discount request audit actions', () => {
  it('are the five names of API Part 4 §10', () => {
    expect([
      DISCOUNT_REQUEST_CREATE,
      DISCOUNT_REQUEST_CANCEL,
      DISCOUNT_REQUEST_REMOVE,
      DISCOUNT_REQUEST_APPROVE,
      DISCOUNT_REQUEST_REJECT,
    ]).toEqual([
      'discount_request.create',
      'discount_request.cancel',
      'discount_request.remove',
      'discount_request.approve',
      'discount_request.reject',
    ]);
  });
});
