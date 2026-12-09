// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AUDIT_IDS,
  HNIN_ME,
  KYAW_ZIN_ME,
  R1,
  R1_EVENT,
  R6,
  R6T,
  R6_EVENT,
  auditFetch,
  eventOf,
  rowOf,
} from '../../test/audit-fixtures';
import { renderPos } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-audit-log-screen task 4.3 — spec "The detail drawer shows the human-labelled change, the reason and the
// record link" (AD-AUD-01 · AD-NAV-06 · AD-FMT-02 · AD-FMT-03 · AD-L10N-01 · owner AL4 · AL6 · AL9 ★): "label:
// before → after" with the file's label or the field name, values by the suffix of the field, the reason, the
// actor and the device, *Open record*, *Same request*, the collapsed *Raw data*; a full-screen sheet below
// 768 px; `?drawer=audit:<id>`; Escape closes.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings/audit-log',
  useSearchParams: () => new URLSearchParams(),
}));
const { AuditDetailDrawer } = await import('./AuditDetailDrawer');

const fetchMock = vi.fn<typeof fetch>();
const onOpen = vi.fn<(id: string) => void>();
const onClose = vi.fn<() => void>();
beforeEach(() => {
  window.history.replaceState(null, '', '/settings/audit-log');
  fetchMock.mockReset();
  onOpen.mockReset();
  onClose.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function detail(event: ReturnType<typeof eventOf>) {
  return auditFetch(fetchMock, { [`GET /audit-events/${event.id}`]: () => json(200, event) });
}
function open(event: ReturnType<typeof eventOf>, locale: 'en' | 'my' = 'en', known = true) {
  detail(event);
  const { changes: _c, before_data: _b, after_data: _a, related: _r, ...row } = event;
  return renderPos(
    <AuditDetailDrawer
      id={event.id}
      known={known ? rowOf(row) : undefined}
      onOpen={onOpen}
      onClose={onClose}
    />,
    { me: KYAW_ZIN_ME, locale },
  );
}

describe('Audit detail drawer — the change lines', () => {
  it('Scenario: The B3 phone in English — "Phone: — → 09 7700 0003", Open record to the branch', async () => {
    open(R1_EVENT);
    const line = await screen.findByTestId('audit-change-phone');
    expect(line.textContent).toBe('Phone: — → 09 7700 0003');
    const link = screen.getByRole('link', { name: 'Open record' });
    expect(link.getAttribute('href')).toBe(`/settings/branches/${AUDIT_IDS.B3}`);
    expect(screen.getByTestId('audit-drawer')).toBeTruthy();
    expect(window.location.search).toBe(`?drawer=audit:${AUDIT_IDS.R1}`);
  });

  it('Scenario: The B3 phone in Myanmar — the label of field.branches.phone in Myanmar', async () => {
    open(R1_EVENT, 'my');
    const line = await screen.findByTestId('audit-change-phone');
    expect(line.textContent).toBe('ဖုန်း: — → 09 7700 0003');
  });

  it('Scenario: A field without a label shows its name', async () => {
    open(
      eventOf(R6, {
        changes: [
          { field: 'legacy_ref', label_key: 'field.sales.legacy_ref', before: 'A1', after: 'B2' },
        ],
      }),
    );
    expect((await screen.findByTestId('audit-change-legacy_ref')).textContent).toBe(
      'legacy_ref: A1 → B2',
    );
  });

  it('Scenario: An amount and a time — "Total: 8,000 Ks → 10,000 Ks" and "Finished at: — → 05/Oct/2026 10:42 AM"', async () => {
    open(
      eventOf(R6, {
        changes: [
          {
            field: 'finished_at',
            label_key: 'field.sales.finished_at',
            before: null,
            after: '2026-10-05T10:42:00+06:30',
          },
          {
            field: 'total_amount',
            label_key: 'field.sales.total_amount',
            before: 8000,
            after: 10000,
          },
        ],
      }),
    );
    expect((await screen.findByTestId('audit-change-total_amount')).textContent).toBe(
      'Total: 8,000 Ks → 10,000 Ks',
    );
    expect(screen.getByTestId('audit-change-finished_at').textContent).toBe(
      'Finished at: — → 05/Oct/2026 10:42 AM',
    );
  });

  it('the Myanmar profile writes the money in kyat', async () => {
    open(
      eventOf(R6, {
        changes: [
          {
            field: 'total_amount',
            label_key: 'field.sales.total_amount',
            before: 8000,
            after: 10000,
          },
        ],
      }),
      'my',
    );
    expect((await screen.findByTestId('audit-change-total_amount')).textContent).toContain(
      '10,000 ကျပ်',
    );
  });

  it('a date, a boolean, a number and an object read by their kind', async () => {
    open(
      eventOf(R6, {
        changes: [
          {
            field: 'business_date',
            label_key: 'field.sales.business_date',
            before: '2026-10-04',
            after: '2026-10-05',
          },
          { field: 'is_public', label_key: 'field.branches.is_public', before: false, after: true },
          { field: 'quantity', label_key: 'field.sale_items.quantity', before: 1, after: 2 },
          { field: 'settings', label_key: 'field.sales.settings', before: null, after: { a: 1 } },
        ],
      }),
    );
    expect((await screen.findByTestId('audit-change-business_date')).textContent).toBe(
      'Business date: 04/Oct/2026 → 05/Oct/2026',
    );
    expect(screen.getByTestId('audit-change-is_public').textContent).toBe(
      'Shown on the website: No → Yes',
    );
    expect(screen.getByTestId('audit-change-quantity').textContent).toBe('Quantity: 1 → 2');
    expect(screen.getByTestId('audit-change-settings').textContent).toBe('settings: — → {"a":1}');
  });

  it('a masked value stays masked', async () => {
    open(
      eventOf(R6, {
        changes: [
          { field: 'token_hash', label_key: 'field.sales.token_hash', before: '•••', after: '•••' },
        ],
      }),
    );
    expect((await screen.findByTestId('audit-change-token_hash')).textContent).toBe(
      'token_hash: ••• → •••',
    );
  });

  it('a row without changes says so', async () => {
    open(eventOf(rowOf({ id: AUDIT_IDS.R5, has_changes: false, link_path: null })));
    expect(await screen.findByText('No fields changed.')).toBeTruthy();
  });
});

describe('Audit detail drawer — who, why and where', () => {
  it('shows the time, the actor, the device, the source, the action and the reason', async () => {
    open(
      eventOf(rowOf({ reason: 'Customer asked for a new number' }), { changes: R1_EVENT.changes }),
    );
    const drawer = await screen.findByTestId('audit-drawer');
    const text = drawer.textContent ?? '';
    expect(text).toContain('05/Oct/2026 9:10 AM');
    expect(text).toContain('U Kyaw Zin');
    expect(text).toContain('Windows · Chrome');
    expect(text).toContain('App');
    expect(text).toContain('branch.update');
    expect(text).toContain('Customer asked for a new number');
  });

  it('a job or trigger row has the System as actor and no device or reason line', async () => {
    open(eventOf(R6T));
    const drawer = await screen.findByTestId('audit-drawer');
    expect(drawer.textContent).toContain('System');
    expect(drawer.textContent).toContain('Database');
    expect(screen.queryByText('Reason')).toBeNull();
    expect(screen.queryByText('Device')).toBeNull();
  });

  it.each(['javascript:alert(1)', '//evil.example/x', 'https://evil.example/x'])(
    'a link_path that is not a path of this app (%s) is not followed',
    async (path) => {
      open(eventOf(rowOf({ link_path: path })));
      await screen.findByTestId('audit-drawer');
      expect(screen.queryByRole('link', { name: 'Open record' })).toBeNull();
    },
  );

  it('a row without a record link has no Open record', async () => {
    open(eventOf(rowOf({ link_path: null })));
    await screen.findByTestId('audit-drawer');
    expect(screen.queryByRole('link', { name: 'Open record' })).toBeNull();
  });
});

describe('Audit detail drawer — the same request and the raw data', () => {
  it('Scenario: The finish and its trigger row — Same request lists R6t; it opens its own detail', async () => {
    open(R6_EVENT);
    const related = await screen.findByTestId(`audit-related-${AUDIT_IDS.R6T}`);
    expect(related.textContent).toContain('UPDATE');
    expect(related.textContent).toContain('Database');
    fireEvent.click(related);
    expect(onOpen).toHaveBeenCalledWith(AUDIT_IDS.R6T);
  });

  it('a row without related rows has no Same request', async () => {
    open(R1_EVENT);
    await screen.findByTestId('audit-change-phone');
    expect(screen.queryByText('Same request')).toBeNull();
  });

  it('Raw data is collapsed and holds the redacted images', async () => {
    open(R1_EVENT);
    await screen.findByTestId('audit-change-phone');
    const raw = screen.getByTestId('audit-raw') as HTMLDetailsElement;
    expect(raw.open).toBe(false);
    expect(within(raw).getByText('Raw data')).toBeTruthy();
    const images = raw.querySelectorAll('pre');
    expect(images).toHaveLength(2);
    expect(images[0]?.textContent).toBe(JSON.stringify({ phone: null }, null, 2));
    expect(images[1]?.textContent).toBe(JSON.stringify({ phone: '09 7700 0003' }, null, 2));
  });
});

describe('Audit detail drawer — loading, problems, keyboard and phone', () => {
  it('shows the row the list knows at once, then the changes', async () => {
    open(R1_EVENT);
    expect(screen.getByTestId('audit-drawer').textContent).toContain('branch.update');
    await screen.findByTestId('audit-change-phone');
  });

  it('opens a row outside the loaded page by its id (a notification link)', async () => {
    open(R1_EVENT, 'en', false);
    expect((await screen.findByTestId('audit-change-phone')).textContent).toContain('09 7700 0003');
  });

  it('an unknown or hidden row shows the problem', async () => {
    auditFetch(fetchMock, {
      [`GET /audit-events/${AUDIT_IDS.R1}`]: () => json(404, problem(404, 'not_found')),
    });
    renderPos(
      <AuditDetailDrawer id={AUDIT_IDS.R1} known={undefined} onOpen={onOpen} onClose={onClose} />,
      {
        me: HNIN_ME,
      },
    );
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByTestId('audit-change-phone')).toBeNull();
  });

  it('Escape closes the drawer', async () => {
    open(R1_EVENT);
    await screen.findByTestId('audit-change-phone');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('below 768 px it is a full-screen sheet with the same content', async () => {
    mockViewport(360);
    open(R1_EVENT);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.className).toContain('inset-0');
    expect(await within(dialog).findByTestId('audit-change-phone')).toBeTruthy();
  });
});

void [R1, R6, HNIN_ME];
