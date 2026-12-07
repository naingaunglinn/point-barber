import { FIXTURE_IDS } from '@point/shared/testing';

import type { FixturePerson, SeededApp } from './seeded.js';

// The HTTP of the leave tests (add-leave-requests · A3 / A4): one signed-in caller per fixture person (spec-fixtures
// §2 — Monday 05/Oct/2026) and the calls of the routes, answering the raw response.

export const E = FIXTURE_IDS.employees;
export const U = FIXTURE_IDS.users;
export const PAID = FIXTURE_IDS.leaveTypes.PAID_LEAVE;
export const SICK = FIXTURE_IDS.leaveTypes.SICK_LEAVE;

/** A Paid-leave request body of one FULL day unless given. */
export const body = (date: string, members: Record<string, unknown> = {}) => ({
  leave_type_id: PAID,
  start_date: date,
  end_date: date,
  day_portion: 1,
  ...members,
});

export interface Answer {
  readonly status: number;
  readonly body: unknown;
  readonly headers: Record<string, unknown>;
}

export interface LeavesHttp {
  call(
    method: 'get' | 'post' | 'patch',
    person: FixturePerson,
    path: string,
    payload?: object,
  ): Promise<Answer>;
  create(person: FixturePerson, payload: object): Promise<Answer>;
  update(person: FixturePerson, id: string, payload: object): Promise<Answer>;
  cancel(person: FixturePerson, id: string, payload?: object): Promise<Answer>;
  approve(person: FixturePerson, id: string, payload?: object): Promise<Answer>;
  reject(person: FixturePerson, id: string, payload?: object): Promise<Answer>;
  read(person: FixturePerson, id: string): Promise<Answer>;
  affected(person: FixturePerson, id: string): Promise<Answer>;
}

/** Signs the people in once and returns the calls. */
export async function leavesHttp(
  t: SeededApp,
  people: readonly FixturePerson[],
): Promise<LeavesHttp> {
  const cookies = new Map<FixturePerson, string>();
  for (const person of people) cookies.set(person, (await t.signIn(person)).cookie);
  const call: LeavesHttp['call'] = async (method, person, path, payload) => {
    const cookie = cookies.get(person);
    if (cookie === undefined) throw new Error(`leavesHttp: ${person} is not signed in`);
    const req = t.http[method](`/api/v1${path}`).set('Cookie', cookie);
    const res = await (method === 'get' ? req : req.send(payload ?? {}));
    return { status: res.status, body: res.body as unknown, headers: res.headers };
  };
  return {
    call,
    create: (person, payload) => call('post', person, '/leaves', payload),
    update: (person, id, payload) => call('patch', person, `/leaves/${id}`, payload),
    cancel: (person, id, payload) => call('post', person, `/leaves/${id}/cancel`, payload),
    approve: (person, id, payload) => call('post', person, `/leaves/${id}/approve`, payload),
    reject: (person, id, payload) => call('post', person, `/leaves/${id}/reject`, payload),
    read: (person, id) => call('get', person, `/leaves/${id}`),
    affected: (person, id) => call('get', person, `/leaves/${id}/affected-bookings`),
  };
}
