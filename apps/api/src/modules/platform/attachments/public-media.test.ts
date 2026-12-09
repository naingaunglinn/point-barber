import { Readable } from 'node:stream';
import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';

import type { StaffSessions } from '../rate-limit/staff-sessions.js';
import { StorageObjectMissing, type StorageService } from '../storage/storage.service.js';
import { PublicMediaRules } from './attachment-registries.js';
import type { Attachments } from './attachments.service.js';
import { matchesEtag, PUBLIC_CACHE, PublicMedia, STAFF_CACHE } from './public-media.js';
import type { AttachmentRow } from '../repositories/attachments.repository.js';

// add-attachments-upload tasks 5.1 / 5.4 — the decisions of the public media path with fake collaborators: a rule
// registered by another change (`services`), a variant outside the four, a size that was not made, an object missing
// from the bucket (P8.PUB.05 · P8-RULE-04 · design D10).
const S = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
const S2 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e71';
const ENTITY = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e72';

const row = (id: string, over: Partial<AttachmentRow> = {}): AttachmentRow => ({
  id,
  entity_type: 'services',
  entity_id: ENTITY,
  kind: 2,
  storage_key: `att/2026/10/${id}/original.png`,
  file_name: 'logo-a.png',
  mime_type: 'image/png',
  size_bytes: 1_000,
  uploaded_by_user_id: ENTITY,
  uploaded_at: new Date('2026-10-05T09:00:00+06:30'),
  image_width: 600,
  image_height: 600,
  deleted_at: null,
  deleted_by_user_id: null,
  ...over,
});

function setup(rows: AttachmentRow[], options: { staff?: boolean; objects?: string[] } = {}) {
  const rules = new PublicMediaRules();
  rules.register({ entity_type: 'services', isPublic: ({ id }) => id === S });
  const warn = vi.fn();
  const storage = {
    head: vi.fn((key: string) =>
      Promise.resolve(
        options.objects?.includes(key) === false ? null : { size_bytes: 7, content_type: null },
      ),
    ),
    getStream: vi.fn(() => Promise.resolve(Readable.from([Buffer.from('bytes')]))),
  };
  const media = new PublicMedia(
    {
      findLive: (id: string) => Promise.resolve(rows.find((r) => r.id === id) ?? null),
    } as Attachments,
    rules,
    { hasValidSession: () => Promise.resolve(options.staff === true) } as unknown as StaffSessions,
    storage as unknown as StorageService,
    { warn } as unknown as Logger,
  );
  return { media, warn, storage };
}
const anonymous = { cookie: undefined, ifNoneMatch: undefined };

describe('PublicMedia.serve', () => {
  it('Scenario: A rule registered by another change — the rule of `services` decides', async () => {
    const { media } = setup([row(S), row(S2)]);
    const first = await media.serve(S, 'w400', anonymous);
    expect(first).toMatchObject({ kind: 'file', mime: 'image/webp' });
    await expect(media.serve(S2, 'w400', anonymous)).rejects.toMatchObject({ status: 404 });
  });

  it('Scenario: A size that was not made — w1600 of a 600 px image is the original, the ETag names the variant', async () => {
    const { media, storage } = setup([row(S)]);
    const answer = await media.serve(S, 'w1600', anonymous);
    expect(answer).toMatchObject({
      kind: 'file',
      mime: 'image/png',
      length: 7,
      headers: { 'Cache-Control': PUBLIC_CACHE, ETag: `"${S}-w1600"` },
    });
    expect(storage.head).toHaveBeenCalledWith(`att/2026/10/${S}/original.png`);
  });

  it('Scenario: A variant name outside the list is not found, before any read', async () => {
    const { media, storage } = setup([row(S)]);
    for (const variant of ['w300', 'W400', 'original.png', '']) {
      await expect(media.serve(S, variant, anonymous)).rejects.toMatchObject({ status: 404 });
    }
    await expect(media.serve('not-a-uuid', 'original', anonymous)).rejects.toMatchObject({
      status: 404,
    });
    expect(storage.head).not.toHaveBeenCalled();
  });

  it('a document, a type without a rule and an unknown id are the same 404', async () => {
    const { media } = setup([row(S, { kind: 1 }), row(S2, { entity_type: 'sales' })]);
    for (const id of [S, S2, ENTITY]) {
      await expect(media.serve(id, 'original', anonymous)).rejects.toMatchObject({ status: 404 });
    }
  });

  it('a staff session reads a non-public image with a private cache and no 304; without one it is 404', async () => {
    const rows = [row(S2)];
    await expect(setup(rows).media.serve(S2, 'w400', anonymous)).rejects.toMatchObject({
      status: 404,
    });
    const staff = setup(rows, { staff: true });
    const answer = await staff.media.serve(S2, 'w400', {
      cookie: 'point_session=x',
      ifNoneMatch: `"${S2}-w400"`,
    });
    expect(answer).toMatchObject({ kind: 'file', headers: { 'Cache-Control': STAFF_CACHE } });
  });

  it('Scenario: Conditional request while public — 304 only when the public check passes', async () => {
    const { media } = setup([row(S), row(S2)]);
    await expect(
      media.serve(S, 'original', { cookie: undefined, ifNoneMatch: `"${S}-original"` }),
    ).resolves.toMatchObject({
      kind: 'not_modified',
      headers: { ETag: `"${S}-original"` },
    });
    await expect(
      media.serve(S2, 'original', { cookie: undefined, ifNoneMatch: `"${S2}-original"` }),
    ).rejects.toMatchObject({
      status: 404,
    });
  });

  it('Scenario: The object is gone from the bucket — 404 and one warn line with the id', async () => {
    const gone = setup([row(S)], { objects: [] });
    await expect(gone.media.serve(S, 'original', anonymous)).rejects.toMatchObject({ status: 404 });
    expect(gone.warn).toHaveBeenCalledExactlyOnceWith(
      { attachment_id: S },
      'attachment.object_missing',
    );
    const race = setup([row(S)]);
    race.storage.getStream.mockRejectedValue(new StorageObjectMissing('k'));
    await expect(race.media.serve(S, 'original', anonymous)).rejects.toMatchObject({ status: 404 });
    expect(race.warn).toHaveBeenCalledOnce();
  });
});

describe('matchesEtag', () => {
  it('reads a single value, a list, a weak validator and *', () => {
    const etag = '"a-original"';
    expect(matchesEtag('"a-original"', etag)).toBe(true);
    expect(matchesEtag('"b-original", "a-original"', etag)).toBe(true);
    expect(matchesEtag('W/"a-original"', etag)).toBe(true);
    expect(matchesEtag('*', etag)).toBe(true);
    expect(matchesEtag('"a-w400"', etag)).toBe(false);
    expect(matchesEtag(undefined, etag)).toBe(false);
  });
});
