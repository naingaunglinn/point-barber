import { Controller, Get, Header, Param } from '@nestjs/common';
import {
  type PublicBarbersQuery,
  type PublicBranch,
  type PublicSite,
  publicBarbersQuerySchema,
} from '@point/shared';

import { Public } from '../../../../common/access/public.decorator.js';
import { ZQuery } from '../../../../common/http/zod-validation.pipe.js';
import { PublicLimit } from '../../rate-limit/public-limit.js';
import { PublicBarbersReader } from './public-barbers-reader.js';
import { PublicBranchReader } from './public-branch-reader.js';
import { PublicSiteReader } from './public-site-reader.js';

/** Browsers and proxies may keep a public answer this long (P8-RULE-13 · ADR-006: never above the 10 s target). */
export const PUBLIC_CACHE_CONTROL = 'public, max-age=10';

// The public site API (API Part 8 P8.PUB.01 – 04 · P8-RULE-13 · API-LIM-01): no session, 60 requests a
// minute per address (one `public:read` counter — owner PB-B = A), the web server's `X-Internal-Key` and a
// staff session exempt. P8.PUB.05 (media) is `add-attachments-upload`'s.
@Controller('v1/public')
export class PublicSiteController {
  constructor(
    private readonly site: PublicSiteReader,
    private readonly branches: PublicBranchReader,
    private readonly barbers: PublicBarbersReader,
  ) {}

  /** P8.PUB.01 */
  @Get('site')
  @Public()
  @PublicLimit('public:read', { ssr: 'exempt' })
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  readSite(): Promise<PublicSite> {
    return this.site.read();
  }

  /** P8.PUB.02 */
  @Get('branches')
  @Public()
  @PublicLimit('public:read', { ssr: 'exempt' })
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  listBranches() {
    return this.branches.list();
  }

  /** P8.PUB.03 */
  @Get('branches/:code')
  @Public()
  @PublicLimit('public:read', { ssr: 'exempt' })
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  readBranch(@Param('code') code: string): Promise<PublicBranch> {
    return this.branches.get(code);
  }

  /** P8.PUB.04 */
  @Get('barbers')
  @Public()
  @PublicLimit('public:read', { ssr: 'exempt' })
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  async listBarbers(@ZQuery(publicBarbersQuerySchema) query: PublicBarbersQuery) {
    return { items: await this.barbers.list(query) };
  }
}
