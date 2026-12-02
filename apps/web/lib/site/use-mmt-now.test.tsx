// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpStatus, mmtTimeOfDay } from '@point/shared';

import { MmtClockProvider, useMmtNow } from './use-mmt-now';

// add-public-website-pages task 5.1 — spec "\"Open now\" is computed in the browser from the hours, the closures
// and a fresh server time" (owner PS6 ★): the instant comes from /api/v1/system/status, runs on the browser's own
// clock, falls back to the device's instant, is read in Asia/Yangon and re-renders every minute.
function Time() {
  const now = useMmtNow();
  return <p data-testid="now">{now === null ? 'none' : mmtTimeOfDay(now)}</p>;
}

const fetchMock = vi.fn<typeof fetch>();
const status = (server_time: string) =>
  Response.json({
    maintenance: false,
    until: null,
    message_mm: null,
    message_en: null,
    version: '1',
    server_time,
  });

const shown = () => screen.getByTestId('now').textContent;
const settle = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useMmtNow', () => {
  it('is null until the status answer arrives, then the fresh server time in Myanmar Time', async () => {
    fetchMock.mockResolvedValue(status('2026-10-05T10:00:00+06:30'));
    render(
      <MmtClockProvider>
        <Time />
      </MmtClockProvider>,
    );
    expect(shown()).toBe('none');
    await settle();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/system/status');
    expect(shown()).toBe('10:00');
  });

  it('keeps the server offset and re-renders every minute: a page left open over closing time', async () => {
    fetchMock.mockResolvedValue(status('2026-10-05T20:59:10+06:30'));
    render(
      <MmtClockProvider>
        <Time />
      </MmtClockProvider>,
    );
    await settle();
    expect(shown()).toBe('20:59');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(49_000);
    });
    expect(shown()).toBe('20:59');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(shown()).toBe('21:00');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(shown()).toBe('21:01');
  });

  it('Scenario: A device in another time zone — a wrong device clock does not matter while the status answers', async () => {
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    fetchMock.mockResolvedValue(status('2026-10-05T10:00:00+06:30'));
    render(
      <MmtClockProvider>
        <Time />
      </MmtClockProvider>,
    );
    await settle();
    expect(shown()).toBe('10:00');
  });

  it('falls back to the device instant read in Asia/Yangon when the request fails (a device in UTC)', async () => {
    vi.setSystemTime(new Date('2026-10-05T03:30:00Z'));
    fetchMock.mockRejectedValue(new TypeError('offline'));
    render(
      <MmtClockProvider>
        <Time />
      </MmtClockProvider>,
    );
    await settle();
    expect(shown()).toBe('10:00');
  });

  it('falls back when the status answers with an error', async () => {
    vi.setSystemTime(new Date('2026-10-05T03:30:00Z'));
    fetchMock.mockResolvedValue(
      Response.json({ code: 'internal_error' }, { status: HttpStatus.SERVICE_UNAVAILABLE }),
    );
    render(
      <MmtClockProvider>
        <Time />
      </MmtClockProvider>,
    );
    await settle();
    expect(shown()).toBe('10:00');
  });
});
