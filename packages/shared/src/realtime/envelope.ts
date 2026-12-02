import { z } from 'zod';

import { wireDateTime } from '../schemas/wire.js';
import type { RealtimeEventEntry } from './events.js';

// The envelope every socket receives (API-RT-02 · API-RT-03 · add-realtime-gateway design D3): the four
// members the payload may name are lifted out of `data`, the entry's entity fills the entity pair when the
// payload names none, and `rooms` never goes out.

export const realtimeEnvelopeSchema = z.strictObject({
  event: z.string(),
  /** The publish instant, ISO 8601 to the second with the Asia/Yangon offset (`toMmtIso`). */
  at: wireDateTime,
  branch_id: z.uuid().nullable(),
  entity_type: z.string().nullable(),
  entity_id: z.uuid().nullable(),
  actor_user_id: z.uuid().nullable(),
  data: z.record(z.string(), z.unknown()),
});

export type RealtimeEnvelope = z.infer<typeof realtimeEnvelopeSchema>;

/** The members of a payload that become envelope members; what remains is `data`. */
const LIFTED = ['actor_user_id', 'branch_id', 'entity_id', 'entity_type'] as const;

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/**
 * The envelope of one event: `branch_id`, `actor_user_id` from the payload, else null; `entity_type` and
 * `entity_id` from the payload when it names both, else the entry's entity (`type` and the payload member
 * `id_member`; both null when the entry has none or the optional member is absent — never a type with a
 * null id). The `id_member` stays in `data`.
 */
export function buildEnvelope(
  entry: Pick<RealtimeEventEntry, 'name' | 'entity'>,
  payload: Readonly<Record<string, unknown>>,
  at: string,
): RealtimeEnvelope {
  const ownType = stringOrNull(payload['entity_type']);
  const ownId = stringOrNull(payload['entity_id']);
  const entityId = entry.entity === null ? null : stringOrNull(payload[entry.entity.id_member]);
  const [entityType, entityKey] =
    ownType !== null && ownId !== null
      ? [ownType, ownId]
      : entry.entity !== null && entityId !== null
        ? [entry.entity.type, entityId]
        : [null, null];
  const data = Object.fromEntries(
    Object.entries(payload).filter(([name]) => !LIFTED.some((lifted) => lifted === name)),
  );
  return {
    event: entry.name,
    at,
    branch_id: stringOrNull(payload['branch_id']),
    entity_type: entityType,
    entity_id: entityKey,
    actor_user_id: stringOrNull(payload['actor_user_id']),
    data,
  };
}
