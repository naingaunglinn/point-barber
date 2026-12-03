import { RoleStatus, ScopeType } from '@point/shared';
import type { Logger } from 'pino';
import { describe, expect, it } from 'vitest';

import { Clock } from '../../../common/clock/clock.js';
import type { GrantSourceRows } from '../../../common/access/grant-set.js';
import { MaintenanceGate } from '../settings/maintenance-gate.js';
import { RegisteredGrantSource } from '../settings/ports.js';
import { InMemoryRealtimePublisher } from './in-memory-publisher.js';
import { MaintenanceCut } from './maintenance-cut.js';

// add-realtime-gateway task 4.7 / 4.8 — turning maintenance on closes the open sockets of non-admins
// (RT-12 · API-AUTH-06 · design D6a). The sockets themselves are checked in test/realtime-maintenance.int.test.ts.
class FixedClock extends Clock {
  override now(): Date {
    return new Date('2026-10-05T21:00:00+06:30');
  }
}
class Gate extends MaintenanceGate {
  constructor(private readonly on: boolean) {
    super();
  }
  override assertOpen(): Promise<void> {
    return Promise.resolve();
  }
  override isOn(): Promise<boolean> {
    return Promise.resolve(this.on);
  }
}
const admin: GrantSourceRows = {
  assignments: [
    {
      code: 'settings.update',
      module: 'settings',
      scope_type: ScopeType.COMPANY,
      revoked_at: null,
      permission_archived_at: null,
      role_archived_at: null,
      role_status: RoleStatus.ACTIVE,
      branch_ids: [],
    },
  ],
  branches: [],
};
const barber: GrantSourceRows = { assignments: [], branches: [] };

function setup(on: boolean, rowsOf: (employeeId: string) => GrantSourceRows) {
  const source = new RegisteredGrantSource();
  source.use({
    rowsFor: (employeeId) => {
      try {
        return Promise.resolve(rowsOf(employeeId));
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error('failed'));
      }
    },
  });
  const publisher = new InMemoryRealtimePublisher();
  publisher.connected = [
    { user_id: 'kyawzin', employee_id: 'e1', sockets: 1 },
    { user_id: 'ko-aung', employee_id: 'e4', sockets: 2 },
    { user_id: 'ko-min', employee_id: 'e5', sockets: 1 },
  ];
  const lines: { fields: Record<string, unknown>; message: string }[] = [];
  const log = {
    info: (fields: Record<string, unknown>, message: string) => lines.push({ fields, message }),
  } as unknown as Logger;
  const cut = new MaintenanceCut(new Gate(on), source, publisher, new FixedClock(), log);
  return { cut, publisher, lines };
}
const changed = (key: string) => ({ name: 'settings.changed', payload: { key, branch_id: null } });
const people = (id: string) => (id === 'e1' ? admin : barber);

describe('MaintenanceCut', () => {
  it('An admin keeps his socket, the barbers lose theirs, and the line has counts only', async () => {
    const { cut, publisher, lines } = setup(true, people);
    await cut.handle(changed('system.maintenance'));
    expect(publisher.disconnectedUsers).toStrictEqual(['ko-aung', 'ko-min']);
    expect(lines).toStrictEqual([
      {
        fields: { users: 3, sockets_closed: 3, sockets_kept: 1 },
        message: 'rt.maintenance_cut',
      },
    ]);
  });

  it('Another key, or maintenance still OFF, closes nobody', async () => {
    const other = setup(true, people);
    await other.cut.handle(changed('shop.name'));
    const off = setup(false, people);
    await off.cut.handle(changed('system.maintenance'));
    expect([other.publisher.disconnectedUsers, off.publisher.disconnectedUsers]).toStrictEqual([
      [],
      [],
    ]);
  });

  it('A user whose grants cannot be read is closed, the others are not stopped (fail closed)', async () => {
    const { cut, publisher } = setup(true, (id) => {
      if (id === 'e1') throw new Error('database down');
      return barber;
    });
    await cut.handle(changed('system.maintenance'));
    expect(publisher.disconnectedUsers).toStrictEqual(['kyawzin', 'ko-aung', 'ko-min']);
  });
});
