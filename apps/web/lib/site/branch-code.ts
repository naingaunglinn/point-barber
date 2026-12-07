/** A branch code as the API holds it (API Part 1 §13 #4): 1 – 10 upper-case letters and digits. */
const BRANCH_CODE = /^[A-Z0-9]{1,10}$/;

/**
 * The upper-case code a visitor's text names, or `null` when it cannot be a code. The branch page and the `/book`
 * route upper-case before the loader runs, so a page is cached once, under `branch:<CODE>` (design D7).
 */
export function branchCodeOf(text: string | null | undefined): string | null {
  const code = text?.trim().toUpperCase() ?? '';
  return BRANCH_CODE.test(code) ? code : null;
}
