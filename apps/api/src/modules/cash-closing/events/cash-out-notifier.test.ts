import { describe, expect, it, vi } from 'vitest';

import { CashOutNotifier } from './cash-out-notifier.js';

// add-cash-outs-returns task 8.3 — what the notifier hands to `Notifications.emit` (P8-RULE-02 · owner F12).
function build(taker: string | null = 'Ko Aung') {
  const emit = vi.fn(() => Promise.resolve({ created: 1, recipient_user_ids: [] }));
  const log = { error: vi.fn() };
  const handlers = new Map<string, (event: never) => Promise<void> | void>();
  const notifier = new CashOutNotifier(
    { on: (name: string, handler: never) => handlers.set(name, handler) } as never,
    { emit, admins: vi.fn(() => Promise.resolve(['admin'])) } as never,
    { run: (work: (tx: unknown) => unknown) => Promise.resolve(work({})) } as never,
    {
      callerLocale: () => Promise.resolve('en'),
      ofUsers: () => Promise.resolve(new Map(taker === null ? [] : [['taker', taker]])),
    } as never,
    log as never,
  );
  notifier.register();
  return { emit, log, handlers };
}

const cancel = {
  name: 'cash_out.cancel_notice',
  payload: {
    kind: 'cash_out',
    cash_out_id: 'c1',
    branch_id: 'b3',
    accounting_type: 2,
    amount: 30_000,
    business_date: '2026-10-05',
    actor_user_id: 'actor',
  },
};

describe('CashOutNotifier', () => {
  it('a cancel goes to the admins minus the actor and names no employee or note', async () => {
    const { emit, handlers } = build();
    await handlers.get('cash_out.cancel_notice')?.(cancel as never);
    expect(emit).toHaveBeenCalledWith(
      'cash_out.cancelled',
      expect.objectContaining({ actor_user_id: 'actor', link_params: { cash_out_id: 'c1' } }),
    );
    const input = (emit.mock.calls[0] as unknown as [string, { payload: object }])[1];
    expect(Object.keys(input.payload)).toStrictEqual([
      'kind',
      'cash_out_id',
      'branch_id',
      'accounting_type',
      'amount',
      'business_date',
    ]);
  });

  it('a conversion goes to the admins plus a user taker, with the taker name and no link params', async () => {
    const { emit, handlers } = build();
    await handlers.get('cash_out.convert_notice')?.({
      name: 'cash_out.convert_notice',
      payload: {
        cash_out_id: 'c1',
        branch_id: 'b3',
        amount: 40_000,
        month: '2026-10',
        taken_by_user_id: 'taker',
        taken_by_name: null,
      },
    } as never);
    const input = (
      emit.mock.calls[0] as unknown as [
        string,
        { recipients: string[]; payload: Record<string, unknown> },
      ]
    )[1];
    expect(input.recipients).toStrictEqual(['admin', 'taker']);
    expect(input.payload).toMatchObject({
      taken_by_name: 'Ko Aung',
      month: '2026-10',
      amount: 40_000,
    });
    expect(input.payload).not.toHaveProperty('taken_by_user_id');
  });

  it('a typed taker is named and only the admins are notified', async () => {
    const { emit, handlers } = build(null);
    await handlers.get('cash_out.convert_notice')?.({
      name: 'cash_out.convert_notice',
      payload: {
        cash_out_id: 'c1',
        branch_id: 'b3',
        month: '2026-10',
        taken_by_user_id: null,
        taken_by_name: 'Driver Ko Lin',
      },
    } as never);
    const input = (
      emit.mock.calls[0] as unknown as [
        string,
        { recipients: string[]; payload: Record<string, unknown> },
      ]
    )[1];
    expect(input.recipients).toStrictEqual(['admin']);
    expect(input.payload.taken_by_name).toBe('Driver Ko Lin');
  });

  it('a throwing emit is logged and does not escape', async () => {
    const { emit, log, handlers } = build();
    emit.mockRejectedValueOnce(new Error('boom'));
    await expect(
      handlers.get('cash_out.cancel_notice')?.(cancel as never),
    ).resolves.toBeUndefined();
    expect(log.error).toHaveBeenCalled();
  });
});
