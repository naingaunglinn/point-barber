import type { Problem } from '@point/shared';

import { ApiProblem } from '../api/client';

/** What a refused request shows: the problem, or "unknown" when the request got no answer. */
export type Refusal = Pick<Problem, 'code' | 'request_id' | 'context'>;

export const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

export const refusalOf = (error: unknown): Refusal =>
  error instanceof ApiProblem ? error.problem : NO_ANSWER;
