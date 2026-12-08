// @vitest-environment jsdom
import type { SaleItemDto } from '@point/shared';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderStaff } from '../../test/render';
import { SaleLines } from './SaleLines';

// add-price-override tasks 4.1 / 4.2 — sales-checkout spec "The checkout offers “Change price” to holders and
// shows the list and charged prices" (AD-POS-07 #1 · AD-POS-10 · AD-CMP-06 · AD-PERM-02 · AD-RSN-01 · AD-FORM-11 ·
// owner PO1 / PO2 ★): Ko Aung's Haircut, list 10,000, set to 8,000 by Ma Hnin with a reason.
const REASON = 'Customer complaint — uneven fringe';

const line = (over: Record<string, unknown> = {}) =>
  ({
    id: 'i1',
    service_id: 'svc-1',
    line_type: 1,
    quantity: 1,
    description_en: 'Haircut',
    description_mm: 'ဆံပင်ညှပ်',
    list_price_amount: 10_000,
    unit_price_amount: 10_000,
    line_total_amount: 10_000,
    price_overridden: false,
    price_override_reason: null,
    price_override_by: null,
    removed_at: null,
    effective_performed_by: { id: 'e004', display_name: 'Ko Aung' },
    ...over,
  }) as unknown as SaleItemDto;

const changed = line({
  unit_price_amount: 8_000,
  line_total_amount: 8_000,
  price_overridden: true,
  price_override_reason: REASON,
  price_override_by: { user_id: 'u-hnin', display_name: 'Ma Hnin' },
});

const open = (view: { items: SaleItemDto[]; onChangePrice?: (...args: never[]) => unknown }) => {
  const onChangePrice = vi.fn(async () => true);
  renderStaff(
    <SaleLines
      items={view.items}
      canEdit
      canChangePrice
      onRemove={() => {}}
      onChangePrice={onChangePrice}
    />,
  );
  return onChangePrice;
};
const dialog = () => screen.findByRole('alertdialog');
const priceField = (box: HTMLElement) =>
  within(box).getByRole('textbox', { name: /Price to charge/ }) as HTMLInputElement;
const reasonField = (box: HTMLElement) =>
  within(box).getByRole('textbox', { name: /Reason/ }) as HTMLTextAreaElement;
const save = (box: HTMLElement) => within(box).getByRole('button', { name: 'Save' });

describe('the changed-line display (task 4.2 · AD-POS-07 #1 · PO2 ★)', () => {
  it('a changed line shows the list price struck through, the charged price, "Price changed" and the reason', () => {
    renderStaff(<SaleLines items={[changed]} canEdit={false} onRemove={() => {}} />);
    const row = screen.getByRole('listitem');
    const list = within(row).getByTestId('line-list-price');
    expect(list.textContent).toBe('10,000 Ks');
    expect(list.className).toContain('line-through');
    expect(row.textContent).toContain('8,000 Ks');
    expect(within(row).getByText('Price changed')).toBeTruthy();
    expect(within(row).getByTestId('line-price-reason').textContent).toBe(REASON);
    // The barber sees the change and no control.
    expect(within(row).queryByRole('button', { name: /Change price/ })).toBeNull();
  });

  it('the same display in Myanmar', () => {
    renderStaff(<SaleLines items={[changed]} canEdit={false} onRemove={() => {}} />, {
      locale: 'my',
    });
    const row = screen.getByRole('listitem');
    expect(within(row).getByText('ဈေးပြင်ထား')).toBeTruthy();
    expect(within(row).getByTestId('line-list-price').className).toContain('line-through');
    expect(within(row).getByTestId('line-price-reason').textContent).toBe(REASON);
  });

  it('a line at its list price shows no list price, no flag, no reason', () => {
    renderStaff(<SaleLines items={[line()]} canEdit onRemove={() => {}} />);
    expect(screen.queryByTestId('line-list-price')).toBeNull();
    expect(screen.queryByText('Price changed')).toBeNull();
    expect(screen.queryByTestId('line-price-reason')).toBeNull();
  });

  it('a product line shows the struck list unit price before `quantity × unit price` and its line total', () => {
    const pomade = line({
      line_type: 2,
      service_id: null,
      description_en: 'Pomade',
      quantity: 2,
      list_price_amount: 12_000,
      unit_price_amount: 10_000,
      line_total_amount: 20_000,
      price_overridden: true,
      price_override_reason: 'Damaged box',
    });
    renderStaff(<SaleLines items={[pomade]} canEdit={false} onRemove={() => {}} />);
    const row = screen.getByRole('listitem');
    expect(within(row).getByTestId('line-list-price').textContent).toBe('12,000 Ks');
    expect(within(row).getByTestId('line-quantity-times').textContent).toContain('2 × 10,000 Ks');
    expect(row.textContent).toContain('20,000 Ks');
    expect(within(row).getByTestId('line-price-reason').textContent).toBe('Damaged box');
  });
});

describe('"Change price" (task 4.1 · AD-POS-10)', () => {
  it('shows on each active line only where override_price allows it; a removed line has none', () => {
    const removed = line({
      id: 'i2',
      description_en: 'Shave',
      removed_at: '2026-10-05T10:20:00+06:30',
    });
    const view = renderStaff(
      <SaleLines
        items={[line(), removed]}
        canEdit
        canChangePrice
        onChangePrice={async () => true}
        onRemove={() => {}}
      />,
    );
    expect(screen.getAllByRole('button', { name: /^Change price/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Change price Haircut' })).toBeTruthy();
    view.unmount();
    renderStaff(
      <SaleLines items={[line()]} canEdit onRemove={() => {}} onChangePrice={async () => true} />,
    );
    expect(screen.queryByRole('button', { name: /^Change price/ })).toBeNull();
  });

  it('is named by its line in Myanmar too', () => {
    renderStaff(
      <SaleLines
        items={[line()]}
        canEdit
        canChangePrice
        onChangePrice={async () => true}
        onRemove={() => {}}
      />,
      { locale: 'my' },
    );
    const [first] = screen.getAllByRole('button');
    expect(first?.getAttribute('aria-label')).toBe(`${first?.textContent} ဆံပင်ညှပ်`);
  });

  it('opens the dialog: title, the line, the list price read-only, the charged price prefilled, Save disabled', async () => {
    open({ items: [changed] });
    fireEvent.click(screen.getByRole('button', { name: 'Change price Haircut' }));
    const box = await dialog();
    expect(screen.getByRole('alertdialog', { name: 'Change price' })).toBe(box);
    expect(box.textContent).toContain('Haircut');
    expect(within(box).getByTestId('price-list').textContent).toContain('List price');
    expect(within(box).getByTestId('price-list').textContent).toContain('10,000 Ks');
    expect(priceField(box).value).toBe('8,000');
    expect((save(box) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Save waits for a new price and, below the list price, a reason; then sends both', async () => {
    const onChangePrice = open({ items: [line()] });
    fireEvent.click(screen.getByRole('button', { name: 'Change price Haircut' }));
    const box = await dialog();
    // Same as the charged price: disabled.
    fireEvent.change(reasonField(box), { target: { value: REASON } });
    expect((save(box) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(priceField(box), { target: { value: '8,000' } });
    expect((save(box) as HTMLButtonElement).disabled).toBe(false);
    // A blank reason disables Save again.
    fireEvent.change(reasonField(box), { target: { value: '   ' } });
    expect((save(box) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(reasonField(box), { target: { value: `  ${REASON} ` } });
    fireEvent.click(save(box));
    await vi.waitFor(() =>
      expect(onChangePrice).toHaveBeenCalledWith(expect.objectContaining({ id: 'i1' }), {
        unit_price_amount: 8_000,
        reason: REASON,
      }),
    );
    await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('the money field reads Myanmar digits like any money field (AD-FORM-11): ၈၀၀၀ is 8,000', async () => {
    const onChangePrice = open({ items: [line()] });
    fireEvent.click(screen.getByRole('button', { name: 'Change price Haircut' }));
    const box = await dialog();
    fireEvent.change(priceField(box), { target: { value: '၈၀၀၀' } });
    expect(priceField(box).value).toBe('8,000');
    fireEvent.change(reasonField(box), { target: { value: 'Short beard' } });
    fireEvent.click(save(box));
    await vi.waitFor(() =>
      expect(onChangePrice).toHaveBeenCalledWith(expect.anything(), {
        unit_price_amount: 8_000,
        reason: 'Short beard',
      }),
    );
  });

  it('a price above the list needs the reason too; zero is a price', async () => {
    const onChangePrice = open({ items: [line()] });
    fireEvent.click(screen.getByRole('button', { name: 'Change price Haircut' }));
    const box = await dialog();
    fireEvent.change(priceField(box), { target: { value: '0' } });
    expect((save(box) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(reasonField(box), { target: { value: 'Redo of a cut from yesterday' } });
    expect((save(box) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(save(box));
    await vi.waitFor(() =>
      expect(onChangePrice).toHaveBeenCalledWith(expect.anything(), {
        unit_price_amount: 0,
        reason: 'Redo of a cut from yesterday',
      }),
    );
  });

  it('typing the list price needs no reason and sends none', async () => {
    const onChangePrice = open({ items: [changed] });
    fireEvent.click(screen.getByRole('button', { name: 'Change price Haircut' }));
    const box = await dialog();
    fireEvent.change(priceField(box), { target: { value: '10000' } });
    expect((save(box) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(save(box));
    await vi.waitFor(() =>
      expect(onChangePrice).toHaveBeenCalledWith(expect.anything(), { unit_price_amount: 10_000 }),
    );
  });

  it('"Use list price" sends the list price without a reason; a line at its list price has no such button', async () => {
    const onChangePrice = open({ items: [changed] });
    fireEvent.click(screen.getByRole('button', { name: 'Change price Haircut' }));
    const box = await dialog();
    fireEvent.click(within(box).getByRole('button', { name: 'Use list price' }));
    await vi.waitFor(() =>
      expect(onChangePrice).toHaveBeenCalledWith(expect.anything(), { unit_price_amount: 10_000 }),
    );
  });

  it('a line at its list price has no "Use list price"', async () => {
    open({ items: [line()] });
    fireEvent.click(screen.getByRole('button', { name: 'Change price Haircut' }));
    const box = await dialog();
    expect(within(box).queryByRole('button', { name: 'Use list price' })).toBeNull();
  });

  it('a refused request keeps the dialog open and reads the refusal inside it', async () => {
    const onChangePrice = vi.fn(async () => false);
    renderStaff(
      <SaleLines
        items={[line()]}
        canEdit
        canChangePrice
        onRemove={() => {}}
        onChangePrice={onChangePrice}
        priceProblem={{ code: 'reason_required', request_id: 'abcdef123456' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Change price Haircut' }));
    const box = await dialog();
    // An earlier refusal is not shown on a new opening.
    expect(within(box).queryByRole('alert')).toBeNull();
    fireEvent.change(priceField(box), { target: { value: '8000' } });
    fireEvent.change(reasonField(box), { target: { value: 'x' } });
    fireEvent.click(save(box));
    await vi.waitFor(() => expect(onChangePrice).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('alertdialog')).toBeTruthy();
    expect(within(await dialog()).getByRole('alert').textContent).toContain('reason');
  });

  it('while the request runs Save and "Use list price" are disabled (AD-NET-01)', async () => {
    renderStaff(
      <SaleLines
        items={[changed]}
        canEdit
        canChangePrice
        busy
        onRemove={() => {}}
        onChangePrice={async () => true}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Change price Haircut' }));
    const box = await dialog();
    fireEvent.change(priceField(box), { target: { value: '7000' } });
    fireEvent.change(reasonField(box), { target: { value: 'Owner approved' } });
    expect((save(box) as HTMLButtonElement).disabled).toBe(true);
    expect(
      (within(box).getByRole('button', { name: 'Use list price' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('Keep closes the dialog and sends nothing', async () => {
    const onChangePrice = open({ items: [line()] });
    fireEvent.click(screen.getByRole('button', { name: 'Change price Haircut' }));
    const box = await dialog();
    fireEvent.click(within(box).getByRole('button', { name: 'Keep' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onChangePrice).not.toHaveBeenCalled();
  });
});
