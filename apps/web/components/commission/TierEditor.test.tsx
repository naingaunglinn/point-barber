// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { moneyFromWire } from '@point/shared';

import type { TierRow } from '../../lib/commission/form-values';
import { renderStaff } from '../../test/render';
import { TierEditor } from './TierEditor';

// add-commission-plans task 5.4 — the tier editor (spec "Tier rules…" · AD-PAY-04 · AD-HELP-01 · AD-A11Y-01 ·
// design D9): rows of From / To / Rate %, the continuous bar, From filled from the row above, the last row
// "no limit", the reasons of `tiers_invalid` under the field they concern, the 10-tier limit, the keyboard.
const POINT: TierRow[] = [
  { to: moneyFromWire(2_250_000), rate: '15' },
  { to: null, rate: '20' },
];

function Harness({ initial, locked = false }: Readonly<{ initial: TierRow[]; locked?: boolean }>) {
  const [rows, setRows] = useState(initial);
  return <TierEditor rows={rows} onChange={setRows} locked={locked} />;
}
const type = (testId: string, value: string) =>
  fireEvent.change(screen.getByTestId(testId), { target: { value } });

describe('add-commission-plans · TierEditor', () => {
  it('Scenario: the Point plan — From of row 2 is the To of row 1, the last row says no limit, one bar of two segments', () => {
    renderStaff(<Harness initial={POINT} />);
    expect(screen.getByTestId('tier-from-0').textContent).toBe('0');
    expect(screen.getByTestId('tier-from-1').textContent).toBe('2,250,000');
    expect(screen.getByTestId('tier-to-1').textContent).toBe('no limit');
    expect(screen.queryByTestId('tier-to-0')).toBeNull();
    expect(screen.getAllByTestId('tier-bar-segment')).toHaveLength(2);
    expect(screen.getByTestId('tier-bar').textContent).toContain('15 %');
  });

  it('Scenario: typing the To of row 1 moves the From of row 2 — no gap and no overlap can be typed', () => {
    renderStaff(<Harness initial={POINT} />);
    const row = within(screen.getByTestId('tier-row-0'));
    fireEvent.change(row.getByLabelText(/^To \(blank = no limit\)/), {
      target: { value: '3000000' },
    });
    expect(screen.getByTestId('tier-from-1').textContent).toBe('3,000,000');
  });

  it('Scenario: Add tier appends a row below, frees the old last row, and puts the focus on its Rate', () => {
    renderStaff(<Harness initial={[{ to: null, rate: '12.5' }]} />);
    fireEvent.click(screen.getByTestId('tier-add'));
    expect(screen.getAllByRole('group')).toHaveLength(2);
    expect(document.activeElement).toBe(screen.getByTestId('tier-rate-1'));
    // The old last row now needs an end: middle_open under its To.
    expect(
      within(screen.getByTestId('tier-row-0')).getByText(/tiersReason\.middle_open/),
    ).toBeTruthy();
  });

  it('Scenario: removing the last row leaves the row above as the new "no limit" row', () => {
    renderStaff(<Harness initial={POINT} />);
    fireEvent.click(screen.getByTestId('tier-remove-1'));
    expect(screen.getAllByRole('group')).toHaveLength(1);
    expect(screen.getByTestId('tier-to-0').textContent).toBe('no limit');
    expect(screen.queryByTestId('tier-remove-0')).toBeNull();
  });

  it('Scenario: a rule of tiers_invalid is worded under its row — range_empty under To, rate_decimals under Rate', () => {
    renderStaff(
      <Harness
        initial={[
          { to: moneyFromWire(0), rate: '15' },
          { to: null, rate: '20' },
        ]}
      />,
    );
    const first = within(screen.getByTestId('tier-row-0'));
    expect(first.getByText(/tiersReason\.range_empty/)).toBeTruthy();
    fireEvent.change(first.getByLabelText(/^To \(blank = no limit\)/), {
      target: { value: '1000' },
    });
    expect(screen.queryByText(/tiersReason\.range_empty/)).toBeNull();
    type('tier-rate-1', '12.505');
    expect(
      within(screen.getByTestId('tier-row-1')).getByText(/tiersReason\.rate_decimals/),
    ).toBeTruthy();
    type('tier-rate-1', '100.01');
    expect(
      within(screen.getByTestId('tier-row-1')).getByText(/tiersReason\.rate_out_of_range/),
    ).toBeTruthy();
  });

  it('Scenario: 12.50, 12.5 and 100 pass; a blank or non-numeric rate asks for a number, not a tier reason', () => {
    renderStaff(<Harness initial={[{ to: null, rate: '12.50' }]} />);
    expect(screen.queryByRole('alert')).toBeNull();
    type('tier-rate-0', '100');
    expect(screen.queryByText(/tiersReason/)).toBeNull();
    type('tier-rate-0', '');
    expect(screen.getByText('This field is required.')).toBeTruthy();
    type('tier-rate-0', '1x');
    expect(screen.getByText('This value has the wrong format.')).toBeTruthy();
    expect(screen.queryByText(/tiersReason/)).toBeNull();
  });

  it('Scenario: the 11th tier is not offered — at 10 tiers Add is replaced by the limit text', () => {
    const ten: TierRow[] = Array.from({ length: 10 }, (_, index) => ({
      to: index === 9 ? null : moneyFromWire((index + 1) * 1000),
      rate: '10',
    }));
    renderStaff(<Harness initial={ten} />);
    expect(screen.queryByTestId('tier-add')).toBeNull();
    expect(screen.getByTestId('tier-max')).toBeTruthy();
  });

  it('Scenario: every control has a name and the row is a named group (keyboard and screen reader)', () => {
    renderStaff(<Harness initial={POINT} />);
    for (const group of screen.getAllByRole('group')) {
      expect(group.getAttribute('aria-label')).toMatch(/commission\.tier\.row \d/);
    }
    for (const input of screen.getAllByRole('textbox')) {
      expect(input.getAttribute('id')).toBeTruthy();
      expect(document.querySelector(`label[for="${input.id}"]`)).not.toBeNull();
    }
    for (const button of screen.getAllByRole('button')) {
      expect(button.getAttribute('aria-label') ?? button.textContent).toBeTruthy();
    }
  });

  it('Scenario: a locked editor (the plan is in use) shows the rows as text with no control', () => {
    renderStaff(<Harness initial={POINT} locked />);
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryByTestId('tier-add')).toBeNull();
    const rows = screen.getAllByTestId('tier-row-locked').map((row) => row.textContent);
    expect(rows[0]).toContain('0 – 2,250,000 Ks · 15 %');
    expect(rows[1]).toContain('2,250,000 – no limit · 20 %');
  });
});
