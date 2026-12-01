// add-stock-levels-usage task 2.5 — the nine routes of P6.STK.01 – 08 and P6.PRD.02 are declared first with
// the access decorators of design D2, so their permission rules are reviewed and tested once (task 2.4). A
// handler that passes the guard reaches a service method that a later part builds (A3 usage, adjustment and
// threshold · A4 the reads and the picker · A5 recompute); until then it throws and the route answers 500. The
// access tests therefore assert only that the guard did not refuse (as add-employee-management's did).

/** The body of a declared route whose part has not landed. */
export function notBuilt(task: string): never {
  throw new Error(`not built yet: add-stock-levels-usage task ${task}`);
}
