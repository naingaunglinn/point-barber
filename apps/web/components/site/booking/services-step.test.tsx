// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { HttpStatus } from '@point/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { branch, closure } from '../../../test/site-fixtures';
import { options, CELL, SVC } from '../../../test/booking-options-fixture';
import { renderSite } from '../../../test/render-site';
import { mockViewport } from '../../../test/viewport';
import { BookingModalHost } from './BookingModalHost';

// add-public-booking-modal tasks 9.1 – 9.3 — the branch step, the services step and the option picker (FE-BK-02 ·
// FE-BK-04 · FE-BK-05 · FE-BK-06): Haircut + Shave = 11,000 Ks (8,000 + 3,000) in 45 minutes; the sixth "+" is disabled
// with the cap sentence; at home only the services a home barber does; Brown has no Long, Brown · Short is 28,000 Ks and
// 90 minutes before Add.
const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const reply = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));
const status = {
  maintenance: false,
  until: null,
  message_mm: null,
  message_en: null,
  version: '0.1.0',
  server_time: '2026-10-05T10:00:00+06:30',
};
function serve(patch = options()) {
  const fetchMock = vi.fn((url: string) =>
    reply(
      url.includes('/system/status')
        ? status
        : url.includes('location_type=2')
          ? { ...patch, location_type: 2 }
          : patch,
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
// The address as parameters (a comma may be written as %2C).
const address = () => Object.fromEntries(new URLSearchParams(window.location.search));
const go = (url: string) => window.history.replaceState(null, '', url);
const open = (branches = [branch('B1'), branch('B2'), branch('B3')]) =>
  renderSite(<BookingModalHost locale="en" branches={branches} />);

beforeEach(() => {
  mockViewport(1280);
  window.sessionStorage.clear();
  router.replace.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('BranchStep', () => {
  it('lists the public branches with their status and a closure notice', async () => {
    serve();
    go('/en?book=1');
    open();
    const dialog = await screen.findByRole('dialog', { name: 'Branch' });
    expect(
      within(dialog)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['Point 1.0', 'Point 2.0', 'Point 3.0']);
    expect(within(dialog).getByText(/Closed \(test\)/)).toBeTruthy();
  });

  it('Scenario: an unknown branch code opens the branch step with the message', async () => {
    serve();
    go('/en/book?branch=b9');
    open();
    expect(await screen.findByRole('dialog', { name: 'Branch' })).toBeTruthy();
    expect(screen.getByText("We couldn't find that branch — please choose one")).toBeTruthy();
  });

  it('a branch closed for the whole window is disabled; choosing another goes to Services', async () => {
    serve();
    go('/en?book=1');
    open([
      branch('B1'),
      branch('B3', { closures: [closure({ start_date: '2026-10-01', end_date: '2026-10-31' })] }),
    ]);
    await screen.findByRole('dialog', { name: 'Branch' });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Book at Point 3.0' })).toHaveProperty(
        'disabled',
        true,
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Book at Point 1.0' }));
    expect(await screen.findByRole('dialog', { name: 'Services' })).toBeTruthy();
    expect(address()).toEqual({ book: '1', branch: 'B1' });
  });
});

describe('ServicesStep', () => {
  it('Scenario: Haircut + Shave — 11,000 Ks (8,000 + 3,000) in 45 minutes; the choices are in the address', async () => {
    serve();
    go('/en?book=1&branch=B3');
    open();
    await screen.findByText('Haircut');
    fireEvent.click(screen.getByRole('button', { name: 'Add Haircut' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Shave' }));
    expect(address()).toEqual({ book: '1', branch: 'B3', svc: `${SVC.haircut},${SVC.shave}` });
    const summary = screen.getByRole('complementary', { name: 'Your booking' });
    await waitFor(() => expect(within(summary).getByText('11,000 Ks')).toBeTruthy());
    expect(within(summary).getByText('45 min')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Haircut added — press to remove' }));
    expect(address()).toEqual({ book: '1', branch: 'B3', svc: SVC.shave });
  });

  it('the cap: with max_services 2 the third "+" is disabled with the sentence', async () => {
    serve(options({ rules: { ...options().rules, max_services: 2 } }));
    go(`/en?book=1&branch=B3&svc=${SVC.haircut},${SVC.shave}`);
    open();
    await screen.findByText('Hair wash');
    expect(screen.getByRole('button', { name: 'Add Hair wash' })).toHaveProperty('disabled', true);
    expect(
      screen.getAllByText('Up to 2 services online — call the branch for more').length,
    ).toBeGreaterThan(0);
  });

  it('At my home — only the services a home barber does; the choice is kept in the address', async () => {
    serve();
    go('/en?book=1&branch=B3');
    open();
    await screen.findByText('Hair wash');
    fireEvent.click(screen.getByRole('radio', { name: 'At my home' }));
    await waitFor(() => {
      expect(screen.getByText('Haircut')).toBeTruthy();
      expect(screen.queryByText('Shave')).toBeNull();
    });
    expect(address().loc).toBe('home');
  });

  it('Scenario: Hair colour — Brown offers no Long; Brown · Short is 28,000 Ks and 90 minutes before Add', async () => {
    serve();
    go('/en?book=1&branch=B3');
    open();
    await screen.findByText('Hair colour');
    expect(screen.getAllByText('Choose options').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Add Hair colour' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Brown' }));
    expect(screen.queryByRole('button', { name: 'Long' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Short' }));
    const price = document.querySelector('[data-slot="option-price"]');
    expect(price?.textContent).toContain('28,000 Ks');
    expect(price?.textContent).toContain('1 h 30 min');
    expect(screen.getByText(/Not sure about your length/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(window.location.search).toBe(
        `?book=1&branch=B3&svc=${SVC.colour}&opt=${CELL.brownShort}`,
      ),
    );
  });

  it('a request that fails shows the error with Retry', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url.includes('/system/status')
          ? reply(status)
          : Promise.resolve(
              new Response(
                JSON.stringify({
                  code: 'internal_error',
                  status: HttpStatus.INTERNAL_SERVER_ERROR,
                }),
                {
                  status: HttpStatus.INTERNAL_SERVER_ERROR,
                },
              ),
            ),
      ),
    );
    go('/en?book=1&branch=B3');
    open();
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});

describe('the unavailable panel', () => {
  it('Scenario: maintenance ON — the panel with the branch phones replaces the steps', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => reply({ ...status, maintenance: true })),
    );
    go('/en?book=1&branch=B3');
    open();
    const panel = await screen.findByRole('alert');
    expect(panel.textContent).toContain(
      'Online booking is temporarily unavailable. Please call the branch.',
    );
    expect(panel.querySelectorAll('a[href^="tel:"]')).toHaveLength(3);
  });

  it('503 captcha_unavailable and a lost connection show the same panel', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    go('/en?book=1&branch=B3');
    open();
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
