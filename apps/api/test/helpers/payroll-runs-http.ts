import type { Response } from 'supertest';

import type { FixturePerson, SeededApp } from './seeded.js';

// add-payroll-runs — the payroll run endpoints as the staff app calls them: one session per fixture person.

const API = '/api/v1/payroll-runs';

export interface PayrollRunsHttp {
  get(who: FixturePerson, path?: string): Promise<Response>;
  post(who: FixturePerson, path: string, body: object): Promise<Response>;
}

export function payrollRunsHttp(s: SeededApp): PayrollRunsHttp {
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
    async post(who, path, body) {
      return s.http
        .post(`${API}${path}`)
        .set('Cookie', await cookie(who))
        .send(body);
    },
  };
}
