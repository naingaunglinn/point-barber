// The generator writes a year of synthetic rows, so it refuses anything but a throw-away database (add-reports-sales
// task 2.1 · spec "A one-year synthetic dataset exists …"): never `NODE_ENV=production` (or `APP_ENV=production`),
// and only a database named `point_perf` or `point_test_*`.

const ALLOWED_DATABASE = /^(point_perf|point_test_[a-z0-9_]+)$/;

export interface TargetInput {
  readonly nodeEnv: string | undefined;
  readonly appEnv?: string | undefined;
  readonly databaseUrl: string;
}

/** The database name of a connection URL; throws when the target is not allowed. */
export function assertSafeTarget(input: TargetInput): string {
  if (input.nodeEnv === 'production' || input.appEnv === 'production') {
    throw new Error('perf-dataset: refused — the environment is production');
  }
  const name = decodeURIComponent(new URL(input.databaseUrl).pathname.replace(/^\//, ''));
  if (!ALLOWED_DATABASE.test(name)) {
    throw new Error(
      `perf-dataset: refused — database "${name}" is not point_perf or point_test_*`,
    );
  }
  return name;
}
