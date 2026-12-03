import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { type vi, expect } from 'vitest';
import { z } from 'zod';

import { SUPPLIERS } from './purchase-fixtures';
import { json } from './render';
import { CATEGORIES, pickOf, stockFetch } from './stock-fixtures';

// ———— helpers of the purchase screens' tests ————

/** The JSON body of a request a test made. */
export const bodyOf = (init: RequestInit | undefined): Record<string, unknown> =>
  z.record(z.string(), z.unknown()).parse(JSON.parse(String(init?.body ?? '{}')));

type Routes = Parameters<typeof stockFetch>[1];

/** The answers every purchase screen's picker calls get, plus the test's own. */
export function purchaseFetch(
  fetchMock: ReturnType<typeof vi.fn<typeof fetch>>,
  extra: Routes = {},
) {
  return stockFetch(fetchMock, {
    'GET /suppliers/picker': () => json(200, SUPPLIERS),
    'GET /product-categories': () => json(200, CATEGORIES),
    'GET /products/picker': () =>
      json(200, { items: [pickOf('SHAMPOO'), pickOf('POMADE'), pickOf('HAIR_COLOUR_BLACK')] }),
    ...extra,
  });
}

export const formLine = (index: number) => screen.getByTestId(`purchase-line-${index}`);
export const typeInto = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });

/** Adds a line, chooses the product in the picker and types the quantity and the unit cost. */
export async function fillLine(index: number, product: string, quantity: string, cost: string) {
  fireEvent.click(screen.getByTestId('purchase-add-line'));
  fireEvent.click(screen.getByTestId(`purchase-line-${index}-choose`));
  fireEvent.click(await screen.findByTestId(`picker-row-${product}`));
  await waitFor(() => expect(screen.queryByTestId('product-picker')).toBeNull());
  typeInto(within(formLine(index)).getByLabelText(/Quantity/), quantity);
  typeInto(within(formLine(index)).getByLabelText(/Unit cost/), cost);
}
