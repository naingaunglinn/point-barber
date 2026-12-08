import { googleStartQuerySchema, handoffBodySchema, handoffConfirmBodySchema } from '@point/shared';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

// add-android-shell task 1.7 — P1.AUTH.03 (`client`, `challenge`) and P1.AUTH.06 (the hand-off body)
// against Part 1 v1.16 of the OpenAPI (point-sdd docs/api/openapi/part1-foundation.yaml). Part 1 lives
// in point-sdd, which CI does not check out, so the members are copied here from `authGoogleStart` and
// `authHandoff`; the full comparison (`openapi:check`) is add-ci-guard-rails.
const CONTRACT = {
  client: { type: 'string', enum: ['web', 'shell', 'pwa'], default: 'web' },
  challenge: { pattern: '^[A-Za-z0-9_-]{43}$' },
  verifier: { type: 'string', pattern: '^[A-Za-z0-9_-]{43}$' },
  deviceLabel: { type: 'string', maxLength: 100 },
  // v1.16 (owner A + B, 08/Dec/2026): the shell's one-time code and the PWA's confirm decision.
  code: { type: 'string', pattern: '^[A-Za-z0-9_-]{43}$' },
  decision: { type: 'string', enum: ['continue', 'cancel'] },
};

const members = (schema: z.ZodType): Record<string, Record<string, unknown>> =>
  z.toJSONSchema(schema, { io: 'input' }).properties as Record<string, Record<string, unknown>>;

describe('add-android-shell task 1.7 — P1.AUTH.03 / 06 = OpenAPI Part 1 v1.16', () => {
  it('the start query takes client web | shell | pwa, default web', () => {
    expect(members(googleStartQuerySchema).client).toMatchObject(CONTRACT.client);
  });

  it('the start query takes return_to and challenge', () => {
    expect(Object.keys(members(googleStartQuerySchema)).sort()).toStrictEqual([
      'challenge',
      'client',
      'return_to',
    ]);
  });

  it('the challenge and the verifier are 43 base64url characters; the label is at most 100', () => {
    const body = members(handoffBodySchema);
    expect(body.verifier).toMatchObject(CONTRACT.verifier);
    expect(body.device_label).toMatchObject(CONTRACT.deviceLabel);
    expect(body.code).toMatchObject(CONTRACT.code);
    expect(z.toJSONSchema(handoffBodySchema, { io: 'input' }).required).not.toContain('code');
    expect(z.toJSONSchema(handoffBodySchema, { io: 'input' }).required).toStrictEqual(['verifier']);
    // The start query checks its challenge with the same pattern, only for shell and pwa.
    const accepts = (challenge: string) =>
      googleStartQuerySchema.safeParse({ client: 'shell', challenge }).success;
    expect(accepts('a'.repeat(43))).toBe(true);
    expect(new RegExp(CONTRACT.challenge.pattern).test('a'.repeat(43))).toBe(true);
    expect(accepts('a'.repeat(44))).toBe(false);
  });

  it('the confirm body (P1.AUTH.07) is { decision: continue | cancel }, required', () => {
    expect(members(handoffConfirmBodySchema).decision).toMatchObject(CONTRACT.decision);
    expect(z.toJSONSchema(handoffConfirmBodySchema, { io: 'input' }).required).toStrictEqual([
      'decision',
    ]);
  });
});
