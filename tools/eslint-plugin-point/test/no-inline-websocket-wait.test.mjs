import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

import api from '../../eslint/api.mjs';
import { withoutTypeChecked } from '../../eslint/test/lib.mjs';

// Tier 0 — e2e specs wait for the realtime socket with `socketOpened(page)` (e2e/helpers/socket.ts); the rule
// `point/no-inline-websocket-wait` fails a `waitForEvent('websocket')` written in place in e2e/ (#362).
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const eslint = new ESLint({
  cwd: root,
  overrideConfigFile: true,
  overrideConfig: [
    { files: ['**/*.{ts,tsx}'], languageOptions: { parser: tseslint.parser } },
    ...withoutTypeChecked(api),
  ],
});

async function rules(code, path) {
  const [result] = await eslint.lintText(code, { filePath: join(root, path) });
  return result.messages.map((m) => m.ruleId);
}

const WAIT =
  "declare const page: { waitForEvent(name: string): Promise<unknown> };\nexport const w = page.waitForEvent('websocket');";

describe('point/no-inline-websocket-wait', () => {
  it("Scenario: waitForEvent('websocket') in a spec fails", async () => {
    expect(await rules(WAIT, 'e2e/some.spec.ts')).toEqual(['point/no-inline-websocket-wait']);
  });

  it('Scenario: the helper itself may call it', async () => {
    expect(await rules(WAIT, 'e2e/helpers/socket.ts')).toEqual([]);
  });

  it('Scenario: another event, or socketOpened, is not flagged', async () => {
    const other =
      "declare const page: { waitForEvent(name: string): Promise<unknown> };\nexport const w = page.waitForEvent('dialog');";
    expect(await rules(other, 'e2e/some.spec.ts')).toEqual([]);
  });

  it('Scenario: outside e2e/ the rule is not applied', async () => {
    expect(await rules(WAIT, 'apps/api/src/x.ts')).not.toContain('point/no-inline-websocket-wait');
  });
});
