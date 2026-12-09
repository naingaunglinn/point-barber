// A record drawer is addressable (`?drawer=record:<id>` — AD-NAV-06 · AD-LIST-03 · add-attendance-records
// design D10): the id the address names, if it is one.

const PREFIX = 'record:';

export function recordInAddress(params: { get: (name: string) => string | null }): string | null {
  const value = params.get('drawer');
  return value !== null && value.startsWith(PREFIX) && value.length > PREFIX.length
    ? value.slice(PREFIX.length)
    : null;
}

/** The drawer key of a record (`Drawer`'s `urlKey`). */
export const recordDrawerKey = (id: string): string => `${PREFIX}${id}`;
