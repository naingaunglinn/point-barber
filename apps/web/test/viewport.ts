// A viewport width for the screens whose shared components switch layout with `useMinWidth` (DataTable:
// the table from 768 px, the cards below — AD-LIST-02); jsdom has no matchMedia. As
// packages/ui/src/test/viewport.ts.
//
// The stub is set on the window itself, not with `vi.stubGlobal`: a test file's `afterEach(vi.unstubAllGlobals)`
// ran before React had flushed the passive effects of the last commit, and `useMinWidth` (a new subscribe
// function every render) then called `window.matchMedia` once more on a window without it — CI failed a
// different screen test each run with "window.matchMedia is not a function". jsdom is created per test file,
// so a stub that stays until the file ends reaches no other file.
export function mockViewport(width: number): void {
  const matchMedia = (query: string): MediaQueryList => {
    const min = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? 0);
    return {
      matches: width >= min,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as MediaQueryList;
  };
  for (const target of new Set([globalThis, window])) {
    Object.defineProperty(target, 'matchMedia', {
      configurable: true,
      writable: true,
      value: matchMedia,
    });
  }
}
