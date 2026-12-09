import { describe, expect, it } from 'vitest';

import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  AttachmentPolicies,
  PublicMediaRules,
  SingleImageFields,
} from '../attachments/attachment-registries.js';
import { registerWebsiteAttachments } from './website-attachments.js';

// add-website-management task 6.1 — "The cover and the share image are single-image fields of the site"
// (D13 · P8-RULE-03 / 04): the policy `site` kind 2, the fields `site_cover` / `site_share` and the public rule.
const COMPANY = '0199a3f2-0000-7000-8a00-0000000000c0';
const AUNG = { user_id: '0199a3f2-0000-7000-8002-000000000e04' };
const COVER = '0199a3f2-0000-7000-8b00-0000000000c1';
const SHARE = '0199a3f2-0000-7000-8b00-0000000000d1';
const OTHER = '0199a3f2-0000-7000-8b00-0000000000e1';
const TX = {} as Tx;

function registered(stored: Record<string, string | null> = {}) {
  const policies = new AttachmentPolicies();
  const fields = new SingleImageFields();
  const rules = new PublicMediaRules();
  registerWebsiteAttachments(policies, fields, rules, {
    companyId: () => Promise.resolve(COMPANY),
    imageOf: (_tx, key) => Promise.resolve(stored[key] ?? null),
    publicImages: () => Promise.resolve(Object.values(stored).filter((id) => id !== null)),
  });
  return { policies, fields, rules };
}

describe('add-website-management · the site registrations (task 6.1)', () => {
  it('(site, 2): any staff member reads and may ask to remove the company files; another id is hidden', async () => {
    const policy = registered().policies.of('site', 2);
    expect(await policy?.read(AUNG, COMPANY)).toBe('allow');
    expect(await policy?.remove(AUNG, COMPANY)).toBe('allow');
    expect(await policy?.read(AUNG, OTHER)).toBe('hidden');
    expect(await policy?.remove(AUNG, OTHER)).toBe('hidden');
  });

  it('site_cover and site_share name their own setting member and current file — one never counts the other', async () => {
    const { fields } = registered({
      'site.cover_attachment_id': COVER,
      'site.share_image_attachment_id': SHARE,
    });
    expect(fields.of('site_cover')).toMatchObject({
      member: 'site.cover_attachment_id',
      entity_type: 'site',
    });
    expect(fields.of('site_share')).toMatchObject({
      member: 'site.share_image_attachment_id',
      entity_type: 'site',
    });
    expect(await fields.of('site_cover')?.current(TX, COMPANY)).toBe(COVER);
    expect(await fields.of('site_share')?.current(TX, COMPANY)).toBe(SHARE);
    expect(await registered().fields.of('site_cover')?.current(TX, COMPANY)).toBeNull();
  });

  it('the public rule: public while one of the two settings names the image', async () => {
    const rule = registered({
      'site.cover_attachment_id': COVER,
      'site.share_image_attachment_id': null,
    }).rules.of('site');
    expect(await rule?.isPublic({ id: COVER, entity_id: COMPANY })).toBe(true);
    expect(await rule?.isPublic({ id: OTHER, entity_id: COMPANY })).toBe(false);
  });

  it('registered twice stops start-up (the registries refuse a duplicate)', () => {
    const policies = new AttachmentPolicies();
    const reads = {
      companyId: () => Promise.resolve(COMPANY),
      imageOf: () => Promise.resolve(null),
      publicImages: () => Promise.resolve([]),
    };
    registerWebsiteAttachments(policies, new SingleImageFields(), new PublicMediaRules(), reads);
    expect(() =>
      registerWebsiteAttachments(policies, new SingleImageFields(), new PublicMediaRules(), reads),
    ).toThrow('AttachmentPolicies: ("site", 2) is registered twice');
  });
});
