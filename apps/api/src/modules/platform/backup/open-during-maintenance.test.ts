import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// add-backup-restore task 2.12 — "a test lists every route that carries the decorator (exactly four)" (D5):
// the exception to the maintenance gate cannot be widened by accident. The source is read, so a fifth use
// fails here before it reaches a review.
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [path] : [];
  });
}

describe('@OpenDuringMaintenance (task 2.12)', () => {
  it('is used on exactly the four backup routes, all for backup.restore', () => {
    const uses = sources(SRC).flatMap((path) =>
      readFileSync(path, 'utf8')
        .split('\n')
        .filter((line) => line.trim().startsWith('@OpenDuringMaintenance('))
        .map((line) => `${relative(SRC, path).split(sep).join('/')} ${line.trim()}`),
    );
    expect(uses).toStrictEqual(
      Array.from(
        { length: 4 },
        () =>
          "modules/platform/backup/backups.controller.ts @OpenDuringMaintenance('backup.restore')",
      ),
    );
  });
});
