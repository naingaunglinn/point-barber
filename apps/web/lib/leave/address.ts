// A leave drawer is addressable (`?drawer=leave:<id>` — AD-NAV-06 · AD-LIST-03 · design D10): the id the
// address names, if it is one.

const PREFIX = 'leave:';

export function leaveInAddress(params: { get: (name: string) => string | null }): string | null {
  const value = params.get('drawer');
  return value !== null && value.startsWith(PREFIX) && value.length > PREFIX.length
    ? value.slice(PREFIX.length)
    : null;
}

/** The drawer key of a leave (`Drawer`'s `urlKey`). */
export const leaveDrawerKey = (id: string): string => `${PREFIX}${id}`;
