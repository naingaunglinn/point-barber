import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { expect, it } from 'vitest';

import api from '../../eslint/api.mjs';
import { withoutTypeChecked } from '../../eslint/test/lib.mjs';

// Tier 0 — `point/no-inline-websocket-wait` fails a `waitForEvent('websocket')` written in place in e2e/ (#362).
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const eslint = new ESLint({
  cwd: root,
  overrideConfigFile: true,
  overrideConfig: [
    { files: ['**/*.{ts,tsx}'], languageOptions: { parser: tseslint.parser } },
    ...withoutTypeChecked(api),
  ],
});
const wait = (event) =>
  `declare const page: { waitForEvent(name: string): Promise<unknown> };\nexport const w = page.waitForEvent('${event}');`;
const rules = async (code, path) =>
  (await eslint.lintText(code, { filePath: join(root, path) }))[0].messages.map((m) => m.ruleId);

it("fails waitForEvent('websocket') in a spec", async () => {
  expect(await rules(wait('websocket'), 'e2e/some.spec.ts')).toEqual([
    'point/no-inline-websocket-wait',
  ]);
});

it('allows the helper itself, another event, and code outside e2e/', async () => {
  expect(await rules(wait('websocket'), 'e2e/helpers/socket.ts')).toEqual([]);
  expect(await rules(wait('dialog'), 'e2e/some.spec.ts')).toEqual([]);
  expect(await rules(wait('websocket'), 'apps/api/src/x.ts')).not.toContain(
    'point/no-inline-websocket-wait',
  );
});
