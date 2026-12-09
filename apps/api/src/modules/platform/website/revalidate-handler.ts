import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { AppConfig } from '../../../common/config/config.js';
import { BookingOptionsCache } from './booking-options-cache.js';
import { WebsiteDirectory } from './website-ports.js';

// The handler of the queue `site.revalidate` (add-public-website-pages design D5 · task 3.4 · ADR-006 action
// item 3 · ADR-002 · P8-RULE-18): it `POST`s `{ tags }` to the web hook `${WEB_INTERNAL_BASE}/internal/revalidate`
// with the secret `INTERNAL_REVALIDATE_KEY` in `X-Revalidate-Key` (its own secret — ADR-009), then forgets the
// cached booking options of the branches the tags name. A non-2xx answer or no answer throws, so pg-boss retries the
// job (the queue's retry limit 3 with backoff); no `job.failed` is raised — the site's 5-minute fallback covers a
// lost job. A repeat changes nothing: revalidating a tag and clearing a cache are both idempotent.

/** The web hook is on the same Docker network: it answers within 5 seconds or the attempt fails (design D5). */
export const REVALIDATE_TIMEOUT_MS = 5_000;

const jobData = z.object({ tags: z.array(z.string()).min(1) });

const BRANCH_TAG = /^branch:(.+)$/;

@Injectable()
export class RevalidateHandler {
  constructor(
    private readonly config: AppConfig,
    private readonly directory: WebsiteDirectory,
    private readonly optionsCache: BookingOptionsCache,
  ) {}

  async handle(data: unknown): Promise<void> {
    const { tags } = jobData.parse(data);
    await this.callHook(tags);
    const branchIds = await this.branchesOf(tags);
    if (branchIds.length > 0) this.optionsCache.clear(branchIds);
  }

  /** The web hook; the key is never logged or put into the error. */
  private async callHook(tags: readonly string[]): Promise<void> {
    const { WEB_INTERNAL_BASE, INTERNAL_REVALIDATE_KEY } = this.config.env;
    const response = await fetch(new URL('/internal/revalidate', WEB_INTERNAL_BASE), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Revalidate-Key': INTERNAL_REVALIDATE_KEY },
      body: JSON.stringify({ tags }),
      signal: AbortSignal.timeout(REVALIDATE_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`site.revalidate: the web hook answered ${response.status}`);
  }

  /**
   * Every ACTIVE branch (ordered by code) when the tags hold `site` or `services`; else the ACTIVE branches the
   * `branch:<code>` tags name, in tag order; none when there is neither (the cache is not touched).
   */
  private async branchesOf(tags: readonly string[]): Promise<string[]> {
    const wide = tags.includes('site') || tags.includes('services');
    const codes = tags.flatMap((tag) => BRANCH_TAG.exec(tag)?.[1] ?? []);
    if (!wide && codes.length === 0) return [];
    const branches = await this.directory.branchesForWebsite();
    if (wide) return branches.map((branch) => branch.id);
    const ids = new Set<string>();
    for (const code of codes) {
      const branch = branches.find((candidate) => candidate.code === code);
      if (branch !== undefined) ids.add(branch.id);
    }
    return [...ids];
  }
}
