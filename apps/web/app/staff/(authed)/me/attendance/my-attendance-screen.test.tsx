// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderPos } from '../../../../../test/pos-render';

// add-attendance-clock task 5.1 — the route of Me › My attendance opens for every signed-in employee.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/me/attendance',
  useSearchParams: () => new URLSearchParams(),
}));
const { MyAttendanceScreen } = await import('./my-attendance-screen');

describe('add-attendance-clock · Me › My attendance (route)', () => {
  it('Scenario: any employee opens the page', () => {
    renderPos(<MyAttendanceScreen />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('My attendance');
  });
});
