import { ErrorCode } from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';

// The cursor of the levels list (add-stock-levels-usage design D7): a row has no id of its own (a branch
// without a level row is a synthetic row), so the cursor names the pair — product id and branch id as base64url.
// The sort keys are read from that pair in the same statement, so a row that changed since the last page
// still has its place.

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PAIR = new RegExp(`^(${UUID}):(${UUID})$`);

export interface LevelsCursor {
  readonly product_id: string;
  readonly branch_id: string;
}

export function encodeLevelsCursor(pair: LevelsCursor): string {
  return Buffer.from(`${pair.product_id}:${pair.branch_id}`, 'utf8').toString('base64url');
}

/** A cursor that does not decode is 400 `validation` on `cursor` (API-DATA-08). */
export function decodeLevelsCursor(cursor: string): LevelsCursor {
  const match = PAIR.exec(Buffer.from(cursor, 'base64url').toString('utf8'));
  const product = match?.[1];
  const branch = match?.[2];
  if (product === undefined || branch === undefined) {
    throw new ProblemException(ErrorCode.VALIDATION, 400, {
      errors: [{ field: 'cursor', code: 'invalid_type' }],
    });
  }
  return { product_id: product, branch_id: branch };
}
