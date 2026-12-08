import { pipeline } from 'node:stream';

import { Controller, Get, Param, Req, Res } from '@nestjs/common';
import { HttpStatus } from '@point/shared';
import type { Request, Response } from 'express';

import { Public } from '../../../common/access/public.decorator.js';
import { PUBLIC_MEDIA_BUCKET, PublicLimit } from '../rate-limit/public-limit.js';
import { PublicMedia } from './public-media.js';

// P8.PUB.05 (add-attachments-upload design D10): `GET /v1/public/media/{attachment_id}/{variant}` — no session
// needed. 600 requests a minute per address in a bucket of its own, counted before the row is looked up; a staff
// session is not counted; `X-Internal-Key` is no exemption here (`ssr: 'counted'`). The answer is written on the
// response itself: a 304 must keep its status and a file is piped from the bucket with no redirect.
@Controller('v1/public/media')
export class PublicMediaController {
  constructor(private readonly media: PublicMedia) {}

  @Get(':attachment_id/:variant')
  @Public()
  @PublicLimit(PUBLIC_MEDIA_BUCKET, { ssr: 'counted' })
  async read(
    @Param('attachment_id') id: string,
    @Param('variant') variant: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const answer = await this.media.serve(id, variant, {
      cookie: req.header('cookie'),
      ifNoneMatch: req.header('if-none-match'),
    });
    res.set(answer.headers);
    if (answer.kind === 'not_modified') {
      res.status(HttpStatus.NOT_MODIFIED).end();
      return;
    }
    res.status(HttpStatus.OK).type(answer.mime).set('Content-Length', String(answer.length));
    // A failure after the first byte can only cut the connection; the status line is gone.
    pipeline(answer.stream, res, () => undefined);
  }
}
