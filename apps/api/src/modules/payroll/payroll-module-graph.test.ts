import 'reflect-metadata';

import { MODULE_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it } from 'vitest';

import { AppModule } from '../../app.module.js';
import { PlatformModule, SettingsWrites } from '../platform/index.js';
import { PayrollModule } from './index.js';

// add-salaries-pay-tab task 1.8 — ADR-001 rule 1 · CG-ARCH-01 · D5: `platform` exports `SettingsWrites`
// through its index and `PayrollModule` imports `PlatformModule`, so a provider of `payroll` can inject
// it; the module graph below `AppModule` has no import cycle. Read from the decorators' metadata: no
// database, no application start.

type Constructor = abstract new (...args: never[]) => unknown;

const metadata = (key: string, module: Constructor): unknown[] =>
  (Reflect.getMetadata(key, module) ?? []) as unknown[];

/** The first import cycle reachable from `module`, as a path of module names, or null. */
function cycleFrom(module: Constructor, path: Constructor[] = []): string[] | null {
  if (path.includes(module))
    return [...path.slice(path.indexOf(module)), module].map((m) => m.name);
  for (const child of metadata(MODULE_METADATA.IMPORTS, module)) {
    if (typeof child !== 'function') continue; // a dynamic or forward-referenced module
    const found = cycleFrom(child as Constructor, [...path, module]);
    if (found !== null) return found;
  }
  return null;
}

describe('add-salaries-pay-tab task 1.8 — SettingsWrites for payroll', () => {
  it('PlatformModule exports SettingsWrites and PayrollModule imports PlatformModule', () => {
    expect(metadata(MODULE_METADATA.EXPORTS, PlatformModule)).toContain(SettingsWrites);
    expect(metadata(MODULE_METADATA.IMPORTS, PayrollModule)).toContain(PlatformModule);
  });

  it('the module graph has no import cycle', () => {
    expect(cycleFrom(AppModule)).toBeNull();
  });
});
