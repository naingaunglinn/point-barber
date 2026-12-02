import type { Problem } from '@point/shared';

import type { ProblemException } from './problem.exception.js';

// The body of every problem answer (API-ERR-01 · API-ERR-02 · CG-ERR-02): RFC 9457 problem details with
// the request id in the body. Shared by `ProblemFilter` (the Express routes) and the realtime handshake
// (add-realtime-gateway design D6), which answers outside Nest's filter chain.

/** `not_found` → `Not found`. */
export function titleOf(code: string): string {
  const words = code.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function problemBody(
  siteOrigin: string,
  problem: ProblemException,
  requestId: string,
): Problem {
  const { detail, errors, context, extensions } = problem.options;
  return {
    type: `${siteOrigin}/errors/${problem.code}`,
    title: titleOf(problem.code),
    status: problem.status,
    code: problem.code,
    ...(detail === undefined ? {} : { detail }),
    ...(errors === undefined ? {} : { errors: [...errors] }),
    ...(context === undefined ? {} : { context: { ...context } }),
    ...extensions,
    request_id: requestId,
  };
}
