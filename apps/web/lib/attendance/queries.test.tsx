// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type WarningDto } from '@point/shared';
import { Button } from '@point/ui';

import { B1_TOKEN, B3_TOKEN, recordOf, statusOf } from '../../test/attendance-fixtures';
import { IDS } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import type { ScreenProblem } from '../pos/problem';
import { useClockMessages } from './clock-messages';
import { useAttendanceStatus, useClockIn, useClockOut } from './queries';

// add-attendance-clock task 5.2 (spec "Each result has its own message" · AD-ATT-01 · Part 5 §16 · D11): the
// hooks and the mapping of each `error.<code>` and warning to its text with its `context` / `params` — too
// far 240 / 100 / Point 3.0, previous record "Point 1.0 closed at 1:00 PM".
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/me/clock',
  useSearchParams: () => new URLSearchParams(),
}));

const STATUS = 'GET /api/v1/me/attendance/status';
const IN = 'in';
const OUT = 'out';
const RECORD = '0199a3f2-0000-7000-800b-000000000002';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const refusal = (code: string, context?: Record<string, unknown>): ScreenProblem => ({
  code,
  request_id: '',
  ...(context === undefined ? {} : { context }),
});

function Texts({
  problems,
  warnings,
}: Readonly<{ problems: readonly ScreenProblem[]; warnings: readonly WarningDto[] }>) {
  const messages = useClockMessages();
  return (
    <>
      {problems.map((item) => (
        <p key={item.code} data-testid={`problem-${item.code}`}>
          {messages.problemText(item)}
        </p>
      ))}
      <ul data-testid="warnings">
        {messages.warningTexts(warnings).map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
    </>
  );
}

describe('add-attendance-clock · each result has its own message', () => {
  it('Scenario: Too far — 240 m from Point 3.0, within 100 m (D11 locked wording)', async () => {
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf()) });
    renderPos(
      <Texts
        problems={[
          refusal('too_far', { distance_meters: 240, radius_meters: 100, branch_id: IDS.B3 }),
        ]}
        warnings={[]}
      />,
    );
    expect(screen.getByTestId('problem-too_far').textContent).toBe(
      "You're 240 m from Point 3.0; you need to be within 100 m",
    );
  });

  it('Scenario: Too far, in Myanmar', () => {
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf()) });
    renderPos(
      <Texts
        problems={[
          refusal('too_far', { distance_meters: 240, radius_meters: 100, branch_id: IDS.B3 }),
        ]}
        warnings={[]}
      />,
      { locale: 'my' },
    );
    expect(screen.getByTestId('problem-too_far').textContent).toBe(
      'ပွိုင့် ၃.၀ နဲ့ 240 m ဝေးနေပါတယ်; 100 m အတွင်း ရှိရပါမယ်',
    );
  });

  it('Scenario: every refusal reads as its own text', () => {
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf()) });
    const expected: Record<string, string> = {
      gps_inaccurate: 'Location not precise enough — wait a moment or step outside',
      qr_invalid: 'This code is not valid.',
      qr_revoked: 'This code was replaced. Scan the new code.',
      not_assigned_to_branch: 'This person is not assigned to this branch on this date.',
      branch_location_missing:
        'This branch has no location yet. Ask your manager to record your attendance.',
      manual_only_mode: 'Clock-in is turned off. Your manager records your attendance.',
      already_clocked_in: "You're already clocked in at this branch.",
      not_clocked_in: "You're not clocked in.",
    };
    renderPos(
      <Texts problems={Object.keys(expected).map((code) => refusal(code))} warnings={[]} />,
    );
    for (const [code, text] of Object.entries(expected)) {
      expect(screen.getByTestId(`problem-${code}`).textContent).toBe(text);
    }
  });

  it('Scenario: a code the app does not know reads as the general error', () => {
    renderPos(<Texts problems={[refusal('brand_new_code')]} warnings={[]} />);
    expect(screen.getByTestId('problem-brand_new_code').textContent).toBe(
      'Something went wrong. Try again.',
    );
  });

  it('Scenario: warnings — late, early leave, no shift and the closed branch with its time', async () => {
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf()) });
    renderPos(
      <Texts
        problems={[]}
        warnings={[
          { code: 'late', params: { minutes: 12 } },
          { code: 'early_leave', params: { minutes: 30 } },
          { code: 'no_shift_today' },
          {
            code: 'previous_record_closed',
            params: {
              record_id: RECORD,
              branch_id: '0199a3f2-0000-7000-8001-0000000000b1',
              clock_out_at: '2026-10-05T13:00:00+06:30',
            },
          },
          { code: 'a_warning_this_screen_does_not_know' },
        ]}
      />,
    );
    // The branch of the closed record is named from today's branches (P5.ATT.01) once the status is read.
    await waitFor(() => expect(screen.getByTestId('warnings').textContent).toContain('Point 1.0'));
    expect(
      [...screen.getByTestId('warnings').querySelectorAll('li')].map((li) => li.textContent),
    ).toStrictEqual([
      'Late 12 min',
      'Left 30 min early',
      'No shift matches this time — your time is recorded.',
      'Point 1.0 closed at 1:00 PM',
    ]);
  });
});

function Calls({ token }: Readonly<{ token: string }>) {
  const status = useAttendanceStatus();
  const clockIn = useClockIn();
  const clockOut = useClockOut();
  const position = { latitude: 16.8004, longitude: 96.15, accuracy_meters: 12 };
  return (
    <>
      <p data-testid="open">{status.data?.open_record?.id ?? 'none'}</p>
      <Button data-testid="in" onClick={() => clockIn.mutate({ qr_token: token, ...position })}>
        {IN}
      </Button>
      <Button data-testid="out" onClick={() => clockOut.mutate(position)}>
        {OUT}
      </Button>
    </>
  );
}

describe('add-attendance-clock · the clock hooks', () => {
  it('Scenario: the clock calls carry the token and the position — no time, no employee — and load the status again', async () => {
    let open = false;
    routeFetch(fetchMock, {
      [STATUS]: () => json(200, statusOf({ open_record: open ? recordOf() : null })),
      'POST /api/v1/me/attendance/clock-in': () => {
        open = true;
        return json(201, recordOf());
      },
      'POST /api/v1/me/attendance/clock-out': () => {
        open = false;
        return json(200, recordOf({ clock_out_at: '2026-10-05T21:00:00+06:30' }));
      },
    });
    renderPos(<Calls token={B3_TOKEN} />);
    await waitFor(() => expect(screen.getByTestId('open').textContent).toBe('none'));
    screen.getByTestId('in').click();
    await waitFor(() => expect(screen.getByTestId('open').textContent).not.toBe('none'));
    const posted = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/clock-in'));
    expect(JSON.parse(String(posted?.[1]?.body))).toStrictEqual({
      qr_token: B3_TOKEN,
      latitude: 16.8004,
      longitude: 96.15,
      accuracy_meters: 12,
    });
    expect(posted?.[1]?.headers).toMatchObject({ 'X-Requested-With': 'point-app' });
    screen.getByTestId('out').click();
    await waitFor(() => expect(screen.getByTestId('open').textContent).toBe('none'));
    const left = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/clock-out'));
    expect(JSON.parse(String(left?.[1]?.body))).toStrictEqual({
      latitude: 16.8004,
      longitude: 96.15,
      accuracy_meters: 12,
    });
  });

  it('Scenario: a refused clock-in still loads the status again', async () => {
    routeFetch(fetchMock, {
      [STATUS]: json(200, statusOf()),
      'POST /api/v1/me/attendance/clock-in': json(422, problem(422, 'qr_revoked')),
    });
    renderPos(<Calls token={B1_TOKEN} />);
    await waitFor(() => expect(screen.getByTestId('open').textContent).toBe('none'));
    screen.getByTestId('in').click();
    await waitFor(() =>
      expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/status'))).toHaveLength(
        2,
      ),
    );
  });
});
