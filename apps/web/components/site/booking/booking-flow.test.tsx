// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderSite } from '../../../test/render-site';
import { branch } from '../../../test/site-fixtures';
import { DRAFT_KEY, EMPTY_DRAFT } from '../../../lib/site/booking/draft';
import { EMPTY_SELECTION } from '../../../lib/site/booking/url-state';
import { BookCta } from '../BookCta';
import { BookingModalHost } from './BookingModalHost';

// add-public-booking-modal tasks 8.1 – 8.2 · 8.4 – 8.5 — the host, the frame and its questions (FE-BK-00 · FE-BK-12 ·
// FE-BK-16): open on ?book=1 and on /<locale>/book, "Leave booking?" for ✕ / Esc / Back, "Continue your booking?",
// the unavailable panel.
const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const branches = [branch('B1'), branch('B2'), branch('B3')];
const HAIRCUT = '0199a3f2-0000-7000-8000-000000000001';
const status = (maintenance: boolean) =>
  new Response(
    JSON.stringify({
      maintenance,
      until: null,
      message_mm: null,
      message_en: null,
      version: '0.1.0',
      server_time: '2026-10-05T10:00:00+06:30',
    }),
  );

const go = (url: string) => act(() => window.history.replaceState(null, '', url));
const host = () => renderSite(<BookingModalHost locale="en" branches={branches} />);

beforeEach(() => {
  window.sessionStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(() => Promise.resolve(status(false))),
  );
  router.replace.mockClear();
  go('/en');
});
afterEach(() => vi.unstubAllGlobals());

describe('BookingModalHost', () => {
  it('stays closed on a plain page', () => {
    host();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Scenario: QR link — /en/book?branch=b3 opens the modal on the services step with B3 in the summary', async () => {
    go('/en/book?branch=b3');
    host();
    const dialog = await screen.findByRole('dialog', { name: 'Services' });
    expect(dialog.textContent).toContain('Point 3.0');
  });

  it('opens on book=1 at the branch step when the address names no branch', async () => {
    go('/en?book=1');
    host();
    expect(await screen.findByRole('dialog', { name: 'Branch' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveProperty('disabled', true);
    expect(screen.getByText('Choose a branch')).toBeTruthy();
  });

  it('a Book CTA opens it in place — one pushed entry — and a ctrl-click does not', async () => {
    const length = window.history.length;
    renderSite(
      <>
        <BookCta locale="en" branch="b3">
          Book now
        </BookCta>
        <BookingModalHost locale="en" branches={branches} />
      </>,
    );
    fireEvent.click(screen.getByRole('link', { name: 'Book now' }), { ctrlKey: true });
    expect(window.location.search).toBe('');
    fireEvent.click(screen.getByRole('link', { name: 'Book now' }));
    expect(await screen.findByRole('dialog', { name: 'Services' })).toBeTruthy();
    expect(window.location.search).toBe('?book=1&branch=B3');
    expect(window.history.length).toBe(length + 1);
  });

  it('✕ with nothing chosen closes it without a question', async () => {
    go('/en?book=1&branch=B3');
    host();
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('Esc with a service chosen asks "Leave booking?"; Keep booking stays, Leave closes and keeps the draft', async () => {
    go(`/en?book=1&branch=B3&svc=${HAIRCUT}`);
    host();
    await screen.findByRole('dialog', { name: 'Services' });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(await screen.findByRole('alertdialog', { name: 'Leave booking?' })).toBeTruthy();
    expect(screen.getByText('Your selections are kept for this visit.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep booking' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(window.location.search).toContain('book=1');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(window.sessionStorage.getItem(DRAFT_KEY)).toContain(HAIRCUT);
  });

  it('Back with something chosen puts the booking back and asks', async () => {
    go('/en');
    renderSite(
      <>
        <BookCta locale="en" branch="B3" service={HAIRCUT}>
          Book now
        </BookCta>
        <BookingModalHost locale="en" branches={branches} />
      </>,
    );
    fireEvent.click(screen.getByRole('link', { name: 'Book now' }));
    await screen.findByRole('dialog', { name: 'Services' });
    act(() => {
      window.history.replaceState(null, '', '/en');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByRole('alertdialog', { name: 'Leave booking?' })).toBeTruthy();
    expect(window.location.search).toContain('book=1');
  });

  it('reopening over a saved booking asks "Continue your booking?"; Continue restores the choices', async () => {
    window.sessionStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        ...EMPTY_DRAFT,
        selection: { ...EMPTY_SELECTION, branch: 'B3', services: [HAIRCUT], options: [null] },
      }),
    );
    go('/en?book=1');
    host();
    expect(await screen.findByRole('alertdialog', { name: 'Continue your booking?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(window.location.search).toBe(`?book=1&branch=B3&svc=${HAIRCUT}`));
  });

  it('Start again forgets the saved booking', async () => {
    window.sessionStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        ...EMPTY_DRAFT,
        name: 'Ma Hla',
        selection: { ...EMPTY_SELECTION, barber: HAIRCUT },
      }),
    );
    go('/en?book=1');
    host();
    fireEvent.click(await screen.findByRole('button', { name: 'Start again' }));
    await waitFor(() => expect(window.sessionStorage.getItem(DRAFT_KEY)).not.toContain('Ma Hla'));
  });

  it('closing the /en/book entry goes to the branch page of a known branch, else the home page', async () => {
    go('/en/book?branch=B3');
    const view = host();
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    expect(router.replace).toHaveBeenCalledWith('/en/branches/B3');
    view.unmount();
    go('/en/book');
    host();
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    expect(router.replace).toHaveBeenLastCalledWith('/en');
  });

  it('Scenario: maintenance ON — the unavailable panel with the branch phones replaces the steps', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.resolve(status(true))),
    );
    go('/en?book=1&branch=B3');
    host();
    const panel = await screen.findByRole('alert');
    expect(panel.textContent).toContain(
      'Online booking is temporarily unavailable. Please call the branch.',
    );
    expect(panel.querySelectorAll('a[href^="tel:"]')).toHaveLength(3);
  });

  it('a lost connection shows the same panel', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    go('/en?book=1&branch=B3');
    host();
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
