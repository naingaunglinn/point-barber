import { HttpStatus, type Problem } from '@point/shared';

import { PUBLIC_API_BASE } from '../../../env';
import { ApiProblem } from '../../api/client';

// The website's own API client (design D12 · FE-PERF-03 · API-AUTH-06): plain `fetch` to the same origin's
// `/api/v1/public/…`, no session and no CSRF header (the public routes skip them), a problem body parsed into the
// staff client's `ApiProblem`, and an `AbortSignal` so a stale lookup is dropped when the choice moves on. Booking
// data is never cached in the browser (`cache: 'no-store'`).
export class NetworkFailure extends Error {
  constructor() {
    super('network');
    this.name = 'NetworkFailure';
  }
}

export interface PublicRequest {
  readonly method?: 'GET' | 'POST';
  readonly body?: unknown;
  readonly signal?: AbortSignal;
  readonly query?: Readonly<Record<string, string | readonly string[] | undefined>>;
}

const searchOf = (query: PublicRequest['query']): string => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined) continue;
    for (const one of typeof value === 'string' ? [value] : value) params.append(key, one);
  }
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
};

const isProblem = (data: unknown): data is Problem =>
  typeof data === 'object' && data !== null && 'code' in data && typeof data.code === 'string';

/** `publicApi<T>('/public/booking/options', { query })`. A refusal throws `ApiProblem`; a lost connection `NetworkFailure`. */
export async function publicApi<T>(path: string, request: PublicRequest = {}): Promise<T> {
  const { method = 'GET', body, signal, query } = request;
  let response: Response;
  try {
    response = await fetch(`${PUBLIC_API_BASE}${path}${searchOf(query)}`, {
      method,
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        'X-Client': 'web',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new NetworkFailure();
  }
  const data: unknown = await response.json().catch(() => null);
  if (response.ok) return data as T;
  const problem: Problem = isProblem(data)
    ? data
    : {
        type: 'about:blank',
        title: '',
        status: response.status,
        code: 'internal_error',
        request_id: '',
      };
  const date = response.headers.get('date');
  throw new ApiProblem(response.status, problem, date === null ? undefined : Date.parse(date));
}

/** 503 `maintenance`, 503 `captcha_unavailable` or a lost connection: the booking panel of FE-BK-16 replaces the steps. */
export function isUnavailable(error: unknown): boolean {
  if (error instanceof NetworkFailure) return true;
  return (
    error instanceof ApiProblem &&
    error.status === HttpStatus.SERVICE_UNAVAILABLE &&
    (error.problem.code === 'maintenance' || error.problem.code === 'captcha_unavailable')
  );
}
