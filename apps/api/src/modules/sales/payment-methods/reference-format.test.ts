import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { ErrorCode } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { ReferenceFormat, hasNestedQuantifier } from './reference-format.js';

// add-payment-methods-admin tasks 1.10 and 1.12 — "A reference format must compile, be at most 200
// characters …" (design D5 · P4-RULE-09 · PM6), written before the code.
const NESTED = ['(a+)+', '(a*)*', '(\\d+)*', '(?:a+){2,}', '((a+))+', '(a{2,})*'];
const PLAIN = [
  '^KBZ[0-9]{10}$',
  '^(KBZ)[0-9]{10}$',
  '(ab)+',
  '(a{3}){2}',
  '(a+)?',
  '^[+*]+$',
  '^(\\+)+$',
  '[(a+]+',
  '',
];

function refusal(source: string): ProblemException | null {
  try {
    ReferenceFormat.check(source);
    return null;
  } catch (error) {
    return error as ProblemException;
  }
}

describe('hasNestedQuantifier', () => {
  it.each(NESTED)('finds the nested quantifier of %s', (source) => {
    expect(hasNestedQuantifier(source)).toBe(true);
  });
  it.each(PLAIN)('lets %s through', (source) => {
    expect(hasNestedQuantifier(source)).toBe(false);
  });
});

describe('ReferenceFormat.check', () => {
  it.each(NESTED)('refuses %s with invalid_regex on reference_regex', (source) => {
    const problem = refusal(source);
    expect(problem).toBeInstanceOf(ProblemException);
    expect(problem?.status).toBe(400);
    expect(problem?.code).toBe(ErrorCode.INVALID_REGEX);
    expect(problem?.options.errors).toStrictEqual([
      { field: 'reference_regex', code: 'invalid_regex' },
    ]);
  });

  it.each(['(', '^KBZ[0-9{10}$', 'a'.repeat(201)])('refuses %s', (source) => {
    expect(refusal(source)?.code).toBe(ErrorCode.INVALID_REGEX);
  });

  it.each([...PLAIN, 'a'.repeat(200)])('accepts %s', (source) => {
    expect(refusal(source)).toBeNull();
  });

  it('judges the length before the compile and the compile before the nesting', () => {
    // 201 characters that also do not compile: still one invalid_regex answer, never a throw of its own.
    expect(refusal(`(${'a'.repeat(200)}`)?.code).toBe(ErrorCode.INVALID_REGEX);
    expect(refusal('(a+)+(')?.code).toBe(ErrorCode.INVALID_REGEX);
  });

  it('treats null and undefined as no pattern', () => {
    expect(() => ReferenceFormat.check(null)).not.toThrow();
    expect(() => ReferenceFormat.check(undefined)).not.toThrow();
  });
});

describe('parity with the checkout (design D5)', () => {
  // `Payments.add` builds the pattern with `new RegExp(method.reference_regex)`; the check must give the
  // same compile verdict, so a stored pattern never throws at the till.
  const SOURCES = [
    ...PLAIN,
    '(',
    ')',
    '[',
    '^KBZ[0-9{10}$',
    '*a',
    '(?<n>a)\\k<n>',
    '(?<n',
    'a{2,1}',
  ];
  const compiles = (source: string): boolean => {
    try {
      new RegExp(source);
      return true;
    } catch {
      return false;
    }
  };

  it('the checkout still compiles the stored pattern with new RegExp and no flags', () => {
    const payments = readFileSync(
      fileURLToPath(new URL('../payments/payments.ts', import.meta.url)),
      'utf8',
    );
    expect(payments).toContain('new RegExp(method.reference_regex)');
  });

  it.each(SOURCES)('%s: the same verdict', (source) => {
    const accepted = refusal(source) === null;
    expect(accepted).toBe(compiles(source));
  });
});
