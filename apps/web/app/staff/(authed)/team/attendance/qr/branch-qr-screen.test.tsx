// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { QR_PEOPLE } from '../../../../../../test/attendance-fixtures';
import { renderPos } from '../../../../../../test/pos-render';

// add-attendance-clock task 5.1 (AD-PERM-02 · AD-STATE-04) — Team › Attendance › Branch QR opens for a holder of
// an `attendance_qr.*` code and shows the 403 page to anyone else.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/team/attendance/qr',
  useSearchParams: () => new URLSearchParams(),
}));
const { BranchQrScreen } = await import('./branch-qr-screen');

describe('add-attendance-clock · Team › Attendance › Branch QR (route)', () => {
  it('Scenario: Ma Hnin opens the page', () => {
    renderPos(<BranchQrScreen />, { me: QR_PEOPLE.hnin });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Branch QR');
  });

  it('Scenario: Ko Aung, a Barber with no code, gets the 403 page', () => {
    renderPos(<BranchQrScreen />, { me: QR_PEOPLE.aung });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
  });
});
