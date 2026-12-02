import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { buildEnvelope, realtimeEnvelopeSchema } from './envelope.js';
import { defineRealtimeEvent, saleFinished, sessionUpdatedEvent, visitStarted } from './events.js';

// add-realtime-gateway task 1.5 — API-RT-02 "The envelope" and "The entity of the envelope comes from the
// catalogue": the lifted members leave `data`, the entity comes from the entry, `rooms` never appears.
const B3 = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a10';
const KO_MIN_USER = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a11';
const KO_AUNG_USER = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a12';
const VISIT = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a13';
const SALE = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a14';
const E004 = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a15';
const AT = '2026-10-05T10:05:00+06:30';

describe('buildEnvelope (task 1.5)', () => {
  it('visit.started of a proxy START: the four members lifted, the rest in data', () => {
    const payload = {
      visit_id: VISIT,
      sale_id: SALE,
      branch_id: B3,
      performed_by_employee_id: E004,
      started_at: AT,
      is_late_entry: false,
      proxy_reason: 1,
      actor_user_id: KO_MIN_USER,
    };
    expect(visitStarted.payload.safeParse(payload).success).toBe(true);
    expect(buildEnvelope(visitStarted, payload, AT)).toStrictEqual({
      event: 'visit.started',
      at: AT,
      branch_id: B3,
      entity_type: 'visits',
      entity_id: VISIT,
      actor_user_id: KO_MIN_USER,
      data: {
        visit_id: VISIT,
        sale_id: SALE,
        performed_by_employee_id: E004,
        started_at: AT,
        is_late_entry: false,
        proxy_reason: 1,
      },
    });
  });

  it('a system event has no actor: branch_id and actor_user_id null, data holds the whole payload', () => {
    const entry = defineRealtimeEvent({
      name: 'job.done',
      payload: z.strictObject({ run: z.int() }),
      entity: null,
    });
    expect(buildEnvelope(entry, { run: 3 }, AT)).toStrictEqual({
      event: 'job.done',
      at: AT,
      branch_id: null,
      entity_type: null,
      entity_id: null,
      actor_user_id: null,
      data: { run: 3 },
    });
  });

  it('sale.finished: entity sales / the sale id, sale_id stays in data', () => {
    const payload = {
      sale_id: SALE,
      visit_id: VISIT,
      receipt_number: 'B3-2026-OCT-00001',
      business_date: '2026-10-05',
      finished_by_user_id: KO_AUNG_USER,
      branch_id: B3,
      actor_user_id: KO_AUNG_USER,
    };
    const envelope = buildEnvelope(saleFinished, payload, AT);
    expect(envelope).toMatchObject({ entity_type: 'sales', entity_id: SALE, branch_id: B3 });
    expect(envelope.data).toStrictEqual({
      sale_id: SALE,
      visit_id: VISIT,
      receipt_number: 'B3-2026-OCT-00001',
      business_date: '2026-10-05',
      finished_by_user_id: KO_AUNG_USER,
    });
  });

  it('an entry with no entity: session.updated gives null entity_type and entity_id', () => {
    expect(buildEnvelope(sessionUpdatedEvent, { reason: 'flag_changed' }, AT)).toStrictEqual({
      event: 'session.updated',
      at: AT,
      branch_id: null,
      entity_type: null,
      entity_id: null,
      actor_user_id: null,
      data: { reason: 'flag_changed' },
    });
  });

  it('the id member is absent: both entity members are null; present: the entity is named', () => {
    const entry = defineRealtimeEvent({
      name: 'schedule.changed',
      payload: z.strictObject({
        branch_id: z.uuid().optional(),
        employee_id: z.uuid().optional(),
        dates: z.array(z.iso.date()),
      }),
      entity: { type: 'employees', id_member: 'employee_id' },
    });
    const dates = ['2026-10-08', '2026-10-09'];
    expect(buildEnvelope(entry, { branch_id: B3, dates }, AT)).toMatchObject({
      branch_id: B3,
      entity_type: null,
      entity_id: null,
      data: { dates },
    });
    expect(buildEnvelope(entry, { employee_id: E004, dates }, AT)).toMatchObject({
      entity_type: 'employees',
      entity_id: E004,
      data: { employee_id: E004, dates },
    });
  });

  it('a related record named in the payload wins and leaves data', () => {
    const entry = defineRealtimeEvent({
      name: 'notification.created',
      payload: z.strictObject({
        notification_id: z.uuid(),
        entity_type: z.string(),
        entity_id: z.uuid(),
      }),
      entity: { type: 'notifications', id_member: 'notification_id' },
    });
    const envelope = buildEnvelope(
      entry,
      { notification_id: VISIT, entity_type: 'bookings', entity_id: SALE },
      AT,
    );
    expect(envelope).toMatchObject({ entity_type: 'bookings', entity_id: SALE });
    expect(envelope.data).toStrictEqual({ notification_id: VISIT });
  });

  it('never carries rooms and passes its own schema; at comes from the caller', () => {
    const envelope = buildEnvelope(sessionUpdatedEvent, { reason: 'role_changed' }, AT);
    expect(realtimeEnvelopeSchema.safeParse(envelope).success).toBe(true);
    expect(JSON.stringify(envelope)).not.toContain('rooms');
    expect(realtimeEnvelopeSchema.safeParse({ ...envelope, rooms: ['company'] }).success).toBe(
      false,
    );
  });
});
