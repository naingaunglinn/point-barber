import { PrismaPg } from '@prisma/adapter-pg';
import { businessDateOf, plusDays } from '@point/shared';

import { PrismaClient } from '../../src/generated/prisma/client.js';
import { DATASET_DAYS, DEFAULT_SEED, RATIO, SALES_PER_BRANCH_DAY } from './constants.js';
import { generateDataset } from './generate.js';
import { assertSafeTarget } from './target-guard.js';

// `pnpm --filter api perf:dataset -- --seed 66 --days 366` (add-reports-sales task 2.1 · docs/engineering/perf-dataset.md):
// fills the database DATABASE_URL names — only `point_perf` or `point_test_*`, never production — with the
// synthetic year ending yesterday, and prints the volume and ratios it used and the rows it wrote.

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

// A script outside src may read process.env (design D19).
const databaseUrl = process.env.DATABASE_URL ?? '';
const database = assertSafeTarget({
  nodeEnv: process.env.NODE_ENV,
  appEnv: process.env.APP_ENV,
  databaseUrl,
});
const seed = Number(argument('seed') ?? DEFAULT_SEED);
const days = Number(argument('days') ?? DATASET_DAYS);
const endDate = argument('end') ?? plusDays(businessDateOf(new Date()), -1);

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
try {
  console.log(
    `perf-dataset: ${database} · seed ${seed} · ${days} days to ${endDate} · ${SALES_PER_BRANCH_DAY} sales a branch-day ` +
      `· ratios ${JSON.stringify(RATIO)}`,
  );
  const counts = await generateDataset({ db, seed, days, endDate, log: console.log });
  console.log(
    `perf-dataset: wrote ${JSON.stringify({ ...counts, total_kyats: String(counts.total_kyats) })}`,
  );
} finally {
  await db.$disconnect();
}
