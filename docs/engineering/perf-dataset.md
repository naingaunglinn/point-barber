# The one-year performance dataset

For `add-reports-sales` (ADR-015 action item 2 · CG-PERF-04 · RS10 ★). A deterministic generator fills a separate
database, `point_perf`, with 366 days of synthetic sales for B1 – B3 — about 300,000 sales and about 1,000,000 money
rows (sales, lines, payments, refunds, refund lines, corrections) — so a report can be timed on a real year before it is
trusted (the load test is part G of the change). Fixture people, services and prices only; no real data, never committed,
never in production.

## Create the database

1. Create an empty database and its roles as for the development database (`db/scripts/migrate.mjs` with
   `MIGRATE_DATABASE_URL` pointing at `point_perf`), then the base seed and the fixture modules (`pnpm db:seed`) against
   it. The generator needs the company, the three branches, the fixture people, the services, the Pomade product and the
   `CASH` / `KBZPAY` methods; it stops with a message when they are missing.
2. Point `DATABASE_URL` at `point_perf` (role `point_app`).

## Run

```sh
DATABASE_URL=postgresql://point_app:…@127.0.0.1:5432/point_perf pnpm --filter api perf:dataset -- --seed 66
```

- `--seed` (default 66), `--days` (default 366) and `--end` (default yesterday, a business date) are the only options.
- It prints the volume and ratios it uses (constants at the top of `apps/api/scripts/perf-dataset/constants.ts`) and, at
  the end, the rows it wrote and Σ `sales.total_amount`. The same seed gives the same counts and the same total.
- It refuses `NODE_ENV=production` (and `APP_ENV=production`) and any database not named `point_perf` or `point_test_*`.
- Rows are written in batches with the triggers on (a sale is inserted OPEN, takes its lines, then finishes). A full run
  takes minutes, not seconds: run it on a developer machine, not on the shared test machine, and never twice into one
  database.
- Not written yet: the closings of past days, cash outs and returns, expenses and manual incomes. They come with the modules
  that write them (`add-daily-closing`, `add-cash-outs-returns`, `add-expenses-incomes`); the generator gains them then, and
  the last three days stay open.

## Reset

Drop and create the database again, then repeat both steps. Receipt counters are written at the end of a run, so the
application can continue the series.

## Tests

A 7-day run on a test database and the plan counts of the full year (about 1,000,000 money rows) are in
`apps/api/test/perf-dataset.int.test.ts` and `apps/api/scripts/perf-dataset/perf-dataset.test.ts`. Never run the full size
in a test.
