// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderSite } from '../../../../test/render-site';

const loaders = vi.hoisted(() => ({ getSystemStatus: vi.fn() }));
vi.mock('../../../../lib/site/loaders', () => loaders);
vi.mock('next/server', () => ({ connection: async () => undefined }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const { default: StatusPage, metadata } = await import('./page');

// add-public-website-pages task 7.5 — the page reads per request and is `noindex`.
describe('/<locale>/status', () => {
  it('is kept out of search results', () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  it('renders the answer of the system status', async () => {
    loaders.getSystemStatus.mockResolvedValue({
      maintenance: false,
      until: null,
      message_mm: null,
      message_en: null,
      version: '1.0.0',
      server_time: '2026-10-05T10:00:00+06:30',
    });
    renderSite((await StatusPage({ params: Promise.resolve({ locale: 'en' }) })) as ReactElement);
    expect(screen.getByText('No maintenance — everything is running')).not.toBeNull();
  });

  it('a first segment that is not a language is a 404', async () => {
    await expect(StatusPage({ params: Promise.resolve({ locale: 'fr' }) })).rejects.toThrow(
      'NEXT_NOT_FOUND',
    );
  });
});
