import { ErrorCode, PAYMENT_METHOD_REGEX_MAX } from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';

// The one place a reference format (`payment_methods.reference_regex`) is judged before it is stored
// (add-payment-methods-admin design D5 · P4-RULE-09 · owner PM6 = B, 18/Nov/2026). Three tests in
// this order: length, compile, nested quantifier. Alternations with overlapping branches are not
// detected (recorded reading 17).

/** A quantifier at `at`: `+`, `*` or a `{n}` / `{n,}` / `{n,m}` brace; `unbounded` is `+`, `*`, `{n,}`. */
function quantifierAt(
  source: string,
  at: number,
): { end: number; unbounded: boolean; repeats: boolean } | null {
  const char = source[at];
  if (char === '+' || char === '*') return { end: at + 1, unbounded: true, repeats: true };
  if (char !== '{') return null;
  const brace = /^\{(\d+)(,(\d*))?\}/.exec(source.slice(at));
  if (brace === null) return null;
  const range = brace[2] !== undefined;
  return {
    end: at + brace[0].length,
    unbounded: range && brace[3] === '',
    // `{n}` repeats a fixed number of times: not a nesting trigger (`(a{3}){2}` is accepted).
    repeats: range,
  };
}

/** Where a class that opens at `open` ends (its `]`, a `]` right after `[` or `[^` being a member). */
function classEnd(source: string, open: number): number {
  let at = open + 1;
  if (source[at] === '^') at += 1;
  if (source[at] === ']') at += 1;
  while (at < source.length && source[at] !== ']') at += source[at] === '\\' ? 2 : 1;
  return at + 1;
}

/** The length of a group opener after its `(`: `?:`, `?=`, `?!`, `?<=`, `?<!` and `?<name>` are part of it. */
function openerLength(source: string, after: number): number {
  if (source[after] !== '?') return 0;
  const next = source[after + 1];
  if (next === ':' || next === '=' || next === '!') return 2;
  if (next !== '<') return 0;
  if (source[after + 2] === '=' || source[after + 2] === '!') return 3;
  const close = source.indexOf('>', after + 2);
  return close === -1 ? 1 : close - after + 1;
}

/**
 * True when a group that holds an unbounded quantifier is itself repeated (`(a+)+`, `(a*)*`,
 * `(?:a+){2,}`, `((a+))+`, `(a{2,})*`) — one left-to-right scan with a stack of open groups (D5).
 * Escaped characters and whole character classes are skipped.
 */
export function hasNestedQuantifier(source: string): boolean {
  const unbounded: boolean[] = [];
  let at = 0;
  while (at < source.length) {
    const char = source[at];
    if (char === '\\') {
      at += 2;
    } else if (char === '[') {
      at = classEnd(source, at);
    } else if (char === '(') {
      unbounded.push(false);
      at += 1 + openerLength(source, at + 1);
    } else if (char === ')') {
      const group = unbounded.pop() ?? false;
      at += 1;
      if (group && quantifierAt(source, at)?.repeats === true) return true;
      // A group that holds an unbounded quantifier makes the group around it unbounded too.
      if (group && unbounded.length > 0) unbounded[unbounded.length - 1] = true;
    } else {
      const quantifier = quantifierAt(source, at);
      if (quantifier?.unbounded === true && unbounded.length > 0)
        unbounded[unbounded.length - 1] = true;
      at = quantifier === null ? at + 1 : quantifier.end;
    }
  }
  return false;
}

const refused = (): ProblemException =>
  new ProblemException(ErrorCode.INVALID_REGEX, 400, {
    errors: [{ field: 'reference_regex', code: ErrorCode.INVALID_REGEX }],
  });

export const ReferenceFormat = {
  /**
   * 400 `invalid_regex` for a pattern over 200 characters, that does not compile (the construction
   * `Payments.add` uses, so a stored pattern never throws at the till) or that holds a nested
   * quantifier. A blank or absent pattern is no pattern (it is stored as NULL) and passes.
   */
  check(source: string | null | undefined): void {
    if (source === null || source === undefined || source.trim() === '') return;
    if (source.length > PAYMENT_METHOD_REGEX_MAX) throw refused();
    try {
      new RegExp(source);
    } catch {
      throw refused();
    }
    if (hasNestedQuantifier(source)) throw refused();
  },
};
