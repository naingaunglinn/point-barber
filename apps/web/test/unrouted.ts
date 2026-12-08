// Fetch mocks that answer by route (`routeFetch`, `stockFetch`) throw on a URL no route names, and record it here. The
// page may catch that rejection like a network error, so the test fails in `afterEach` (test/setup.ts) whatever the
// page did with it. Before, an unrouted URL answered 404 (or a catch-all answered everything) and a screen that crashed
// on an answer it never got passed unseen (#368: the bell).

const unrouted: string[] = [];

/** The error of an unrouted request; the request is remembered for the end of the test. */
export function unroutedError(method: string, url: string): Error {
  unrouted.push(`${method} ${url}`);
  return new Error(`Unrouted fetch: ${method} ${url} - add it to the test's routes`);
}

/** The unrouted requests since the last call, forgotten. */
export function takeUnrouted(): string[] {
  return unrouted.splice(0);
}
