import type { Response } from 'supertest';

import type { FixturePerson, SeededApp } from './seeded.js';

// add-receivables — the receivable writes as the staff app calls them: one session per fixture person,
// an `Idempotency-Key` where the endpoint takes one. Shared by the issue, change and repayment tests.

const API = '/api/v1/receivables';

export interface ReceivablesHttp {
  get(who: FixturePerson, path?: string): Promise<Response>;
  post(who: FixturePerson, path: string, body: object, key?: string): Promise<Response>;
  patch(who: FixturePerson, path: string, body: object): Promise<Response>;
}

export function receivablesHttp(s: SeededApp): ReceivablesHttp {
  const sessions = new Map<FixturePerson, string>();
  const cookie = async (who: FixturePerson): Promise<string> => {
    const known = sessions.get(who);
    if (known !== undefined) return known;
    const { cookie: fresh } = await s.signIn(who);
    sessions.set(who, fresh);
    return fresh;
  };
  return {
    async get(who, path = '') {
      return s.http.get(`${API}${path}`).set('Cookie', await cookie(who));
    },
    async post(who, path, body, key) {
      const req = s.http.post(`${API}${path}`).set('Cookie', await cookie(who));
      return (key === undefined ? req : req.set('Idempotency-Key', key)).send(body);
    },
    async patch(who, path, body) {
      return s.http
        .patch(`${API}${path}`)
        .set('Cookie', await cookie(who))
        .send(body);
    },
  };
}
