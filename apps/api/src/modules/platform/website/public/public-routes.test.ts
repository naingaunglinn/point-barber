import 'reflect-metadata';

import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { RequestMethod } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { ACCESS_METADATA } from '../../../../common/access/public.decorator.js';
import { PUBLIC_LIMIT_METADATA } from '../../rate-limit/public-limit.js';
import { PublicSiteController } from './public-site.controller.js';

// add-public-website-pages task 1.6 — the four public routes (P8.PUB.01 – 04), each with exactly one
// access declaration, `@Public()`, and the `public:read` limit with the SSR exemption (API-PERM-02 ·
// API-LIM-01 · ADR-001). Read from the decorators' metadata: no database, no application start.
describe('PublicSiteController declarations', () => {
  const prototype = PublicSiteController.prototype as unknown as Record<string, unknown>;
  const routes = Object.getOwnPropertyNames(prototype)
    .map((name) => prototype[name])
    .filter((handler): handler is object => typeof handler === 'function')
    .filter((handler) => Reflect.hasMetadata(METHOD_METADATA, handler))
    .map((handler) => ({
      method: RequestMethod[Number(Reflect.getMetadata(METHOD_METADATA, handler))],
      path: String(Reflect.getMetadata(PATH_METADATA, handler)),
      access: Reflect.getMetadata(ACCESS_METADATA, handler),
      limit: Reflect.getMetadata(PUBLIC_LIMIT_METADATA, handler),
    }));

  it('lists the four routes, all public and all limited in the one public:read counter', () => {
    expect(routes.map((route) => `${route.method} ${route.path}`)).toStrictEqual([
      'GET site',
      'GET branches',
      'GET branches/:code',
      'GET barbers',
    ]);
    for (const route of routes) {
      expect(route.access).toStrictEqual({ kind: 'public' });
      expect(route.limit).toStrictEqual({ bucket: 'public:read', ssr: 'exempt' });
    }
  });
});
