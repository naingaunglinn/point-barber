// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DOCUMENT_IDS, documentOf } from '../../test/document-fixtures';
import { EMPLOYEE_IDS, PEOPLE, employeeOf } from '../../test/employee-fixtures';
import { meOf } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { mockViewport } from '../../test/viewport';
import { DocumentsTab } from './DocumentsTab';

// add-employee-documents task 5.7 — spec "The Documents tab lists the files with their facts, an empty state
// and a card layout on a phone" (AD-EMP-02 · AD-STATE-01 – 03 · AD-CMP-07 · AD-LIST-02): the table of a laptop,
// the cards of a phone, the count, the empty state, the skeleton after 400 ms then the calm error with a Retry,
// and no request for a signed link while the tab loads or shows (owner ED3 = A).
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees/x',
  useSearchParams: () => new URLSearchParams(),
}));

const AUNG = employeeOf();
const LIST = `GET /api/v1/employees/${AUNG.id}/documents`;

const fetchMock = vi.fn<typeof fetch>();
// The session query refetches `GET /api/v1/me` on mount; every test of this file answers it.
const routeDocs = (routes: Parameters<typeof routeFetch>[1]) =>
  routeFetch(fetchMock, { 'GET /api/v1/me': json(200, meOf()), ...routes });
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const urlRequests = () =>
  fetchMock.mock.calls.filter(([url]) => String(url).includes('/attachments/'));
const renderTab = () => renderPos(<DocumentsTab employee={AUNG} />, { me: PEOPLE.documents });

describe('add-employee-documents · organization · The Documents tab lists the files', () => {
  it('Scenario: The table on a laptop — nrc-front.pdf · PDF · 150.0 KB · U Kyaw Zin · 05/Oct/2026 10:05 AM, and 1 of 20', async () => {
    mockViewport(1280);
    routeDocs({ [LIST]: json(200, { items: [documentOf()] }) });
    renderTab();
    const row = (await screen.findByTestId(`document-row-${DOCUMENT_IDS.NRC}`)).closest('tr');
    expect(row).not.toBeNull();
    const cells = within(row as HTMLElement)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells).toStrictEqual([
      'nrc-front.pdf',
      'PDF',
      '150.0 KB',
      'U Kyaw Zin',
      '05/Oct/2026 10:05 AM',
    ]);
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toStrictEqual([
      'File name',
      'Type',
      'Size',
      'Added by',
      'Added on',
    ]);
    expect(screen.getByTestId('employee-documents-count').textContent).toBe('1 of 20 documents');
  });

  it('Scenario: Cards on a phone — the same five facts, no table', async () => {
    mockViewport(360);
    routeDocs({ [LIST]: json(200, { items: [documentOf()] }) });
    renderTab();
    const name = await screen.findByTestId(`document-row-${DOCUMENT_IDS.NRC}`);
    expect(screen.queryByRole('table')).toBeNull();
    const card = name.closest('li');
    expect(card?.textContent).toContain('nrc-front.pdf');
    expect(card?.textContent).toContain('PDF · 150.0 KB');
    expect(card?.textContent).toContain('U Kyaw Zin');
    expect(card?.textContent).toContain('05/Oct/2026 10:05 AM');
  });

  it('Scenario: Sizes — KB below a megabyte, MB from 1,048,576 bytes, and the name of each format', async () => {
    mockViewport(1280);
    routeDocs({
      [LIST]: json(200, {
        items: [
          documentOf({
            id: DOCUMENT_IDS.RECEIPT,
            file_name: 'receipt-bill.jpg',
            mime_type: 'image/jpeg',
            size_bytes: 2_621_440,
          }),
          documentOf({
            id: DOCUMENT_IDS.CONTRACT,
            file_name: 'contract-aung.pdf',
            size_bytes: 1_048_575,
          }),
        ],
      }),
    });
    renderTab();
    await screen.findByTestId(`document-row-${DOCUMENT_IDS.RECEIPT}`);
    const text = (id: string) =>
      screen.getByTestId(`document-row-${id}`).closest('tr')?.textContent ?? '';
    expect(text(DOCUMENT_IDS.RECEIPT)).toContain('JPEG');
    expect(text(DOCUMENT_IDS.RECEIPT)).toContain('2.5 MB');
    expect(text(DOCUMENT_IDS.CONTRACT)).toContain('1024.0 KB');
    expect(screen.getByTestId('employee-documents-count').textContent).toBe('2 of 20 documents');
  });

  it('Scenario: Empty — the empty text and 0 of 20 documents', async () => {
    mockViewport(1280);
    routeDocs({ [LIST]: json(200, { items: [] }) });
    renderTab();
    expect(
      await screen.findByText('No documents yet. Add an ID card scan or a contract.'),
    ).toBeTruthy();
    expect(screen.getByTestId('employee-documents-count').textContent).toBe('0 of 20 documents');
  });

  it('Scenario: Loading and failing — a skeleton after 400 ms, then the error with a Retry and an error id', async () => {
    mockViewport(1280);
    let answered = false;
    routeDocs({
      [LIST]: async () => {
        await new Promise((resolve) => setTimeout(resolve, 600));
        answered = true;
        return json(500, problem(500, 'internal_error', { request_id: 'req-edoc-1' }));
      },
    });
    renderTab();
    expect(screen.getByTestId('employee-documents-loading')).toBeTruthy();
    await waitFor(() => expect(answered).toBe(true));
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.getByText(/req-edoc/)).toBeTruthy();
    expect(screen.queryByTestId('employee-documents-loading')).toBeNull();
  });

  it('Scenario: Opening the tab asks for no link — an image document makes no request to a URL endpoint', async () => {
    mockViewport(1280);
    routeDocs({
      [LIST]: json(200, {
        items: [
          documentOf({
            id: DOCUMENT_IDS.RECEIPT,
            file_name: 'receipt-bill.jpg',
            mime_type: 'image/jpeg',
            image: { width: 1200, height: 1600, variants: ['original', 'w400', 'w800'] },
          }),
        ],
      }),
    });
    renderTab();
    await screen.findByTestId(`document-row-${DOCUMENT_IDS.RECEIPT}`);
    expect(screen.queryByRole('img')).toBeNull();
    expect(urlRequests()).toStrictEqual([]);
    expect(EMPLOYEE_IDS.E004).toBe(AUNG.id);
  });
});
