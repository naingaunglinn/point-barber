// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderSite } from '../../test/render-site';
import { branch } from '../../test/site-fixtures';
import { ErrorView } from './ErrorView';
import { NotFoundView } from './NotFoundView';
import { SiteContactsProvider } from './SiteContacts';
import { StatusView } from './StatusView';

const STATUS = {
  maintenance: true,
  until: '2026-10-05T14:00:00+06:30',
  message_mm: 'ဒေတာ ပြန်ထည့်နေပါတယ်',
  message_en: 'Backup restore',
  version: '1.4.2',
  server_time: '2026-10-05T10:00:00+06:30',
};

// add-public-website-pages tasks 7.4 / 7.5 — spec "The 404 and error pages help the visitor on" and "A read-only status
// page shows the maintenance state".
describe('the 404 page', () => {
  it('Scenario: A wrong address — links to /en, /en#branches and /en/book', () => {
    renderSite(<NotFoundView />);
    expect(screen.getByRole('heading', { name: "We can't find that page" })).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/en');
    expect(screen.getByRole('link', { name: 'Branches' }).getAttribute('href')).toBe(
      '/en#branches',
    );
    expect(screen.getByRole('link', { name: 'Book now' }).getAttribute('href')).toBe('/en/book');
  });

  it('has a document title in the page language (axe document-title)', () => {
    renderSite(<NotFoundView />);
    expect(document.title).toBe("We can't find that page");
  });

  it('in Myanmar the links keep the language', () => {
    renderSite(<NotFoundView />, { locale: 'my' });
    expect(screen.getByRole('heading', { name: 'ဒီစာမျက်နှာကို မတွေ့ပါ' })).not.toBeNull();
    expect(screen.getByRole('link', { name: 'ပင်မစာမျက်နှာ' }).getAttribute('href')).toBe('/my');
  });
});

describe('the error page', () => {
  it('Scenario: the message, a retry button and the branch phones the frame had', () => {
    const retry = vi.fn();
    renderSite(
      <SiteContactsProvider branches={[branch('B1'), branch('B3')]}>
        <ErrorView onRetry={retry} />
      </SiteContactsProvider>,
    );
    expect(
      screen.getByRole('heading', { name: 'Something went wrong on our side' }),
    ).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: '09 7700 0001' }).getAttribute('href')).toBe(
      'tel:+95977000001',
    );
    expect(screen.getByRole('link', { name: '09 7700 0003' }).getAttribute('href')).toBe(
      'tel:+95977000003',
    );
  });

  it('without a frame there are no phone numbers, only the message and the retry', () => {
    renderSite(<ErrorView onRetry={() => undefined} />);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Retry' })).not.toBeNull();
  });
});

describe('the status page', () => {
  it('Scenario: During maintenance — on, the end time, the message and the version', () => {
    renderSite(<StatusView locale="en" status={STATUS} />);
    expect(screen.getByText('Maintenance is on')).not.toBeNull();
    expect(screen.getByText('Until 05/Oct/2026 2:00 PM')).not.toBeNull();
    expect(screen.getByText('Backup restore')).not.toBeNull();
    expect(screen.getByText('Version 1.4.2')).not.toBeNull();
    expect(screen.getByText('Server time 05/Oct/2026 10:00 AM')).not.toBeNull();
  });

  it('has the document title Service status (axe document-title)', () => {
    renderSite(<StatusView locale="en" status={STATUS} />);
    expect(document.title).toBe('Service status');
  });

  it('shows the message of the page language, the other one when it is empty', () => {
    renderSite(<StatusView locale="my" status={STATUS} />, { locale: 'my' });
    expect(screen.getByText('ဒေတာ ပြန်ထည့်နေပါတယ်')).not.toBeNull();
    renderSite(<StatusView locale="en" status={{ ...STATUS, message_en: null }} />);
    expect(screen.getAllByText('ဒေတာ ပြန်ထည့်နေပါတယ်').length).toBeGreaterThan(0);
  });

  it('without maintenance it says so and shows no end and no message', () => {
    renderSite(
      <StatusView
        locale="en"
        status={{ ...STATUS, maintenance: false, until: null, message_en: null, message_mm: null }}
      />,
    );
    expect(screen.getByText('No maintenance — everything is running')).not.toBeNull();
    expect(screen.queryByText(/^Until/)).toBeNull();
  });
});
