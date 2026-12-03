import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// add-realtime-gateway task 4.6 — one API instance, in-memory adapter, no Redis (ADR-008 · ADR-001 ·
// system-design §6). Scenario "The dependency list": no adapter, Redis or ioredis in the API's
// dependencies or in the compose files.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../..');
const FORBIDDEN = ['@socket.io/redis-adapter', '@socket.io/postgres-adapter', 'ioredis', 'redis'];
const COMPOSE = [
  'docker-compose.yml',
  'docker-compose.dev.yml',
  'docker-compose.google.yml',
  'docker-compose.staging.yml',
];

describe('Scenario: The dependency list', () => {
  it('apps/api/package.json lists no adapter, Redis or ioredis', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'apps/api/package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    const names = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
    expect(names.filter((name) => FORBIDDEN.includes(name))).toStrictEqual([]);
    expect(names).toContain('socket.io');
  });

  it.each(COMPOSE)('%s has no Redis service or image', (file) => {
    const text = readFileSync(join(ROOT, file), 'utf8').toLowerCase();
    expect(text).not.toMatch(/\bredis\b|ioredis|socket\.io\/(redis|postgres)-adapter/);
  });
});
