import { DIFFERENCE_LINK_TOKEN } from '@point/shared';

// The link between a FINISHED sale and the difference sale made from one of its lines (P4-RULE-12 ·
// design D8): one type 9 row on the original whose reason is
// `difference_sale:<new sale id>:<original sale_item_id> — <reason>`. Pure; no I/O.

const SEPARATOR = ' — ';
const LINK = new RegExp(`^${DIFFERENCE_LINK_TOKEN}([0-9a-f-]{36}):([0-9a-f-]{36})${SEPARATOR}`);

export interface DifferenceLink {
  readonly difference_sale_id: string;
  readonly sale_item_id: string;
}

export const DifferenceLinkToken = {
  encode(differenceSaleId: string, saleItemId: string, reason: string): string {
    return `${DIFFERENCE_LINK_TOKEN}${differenceSaleId}:${saleItemId}${SEPARATOR}${reason}`;
  },

  /** The ids of a link reason; null for any other text (a note typed by hand never matches). */
  parse(reason: string): DifferenceLink | null {
    const match = LINK.exec(reason);
    if (match === null) return null;
    const [, differenceSaleId = '', saleItemId = ''] = match;
    return { difference_sale_id: differenceSaleId, sale_item_id: saleItemId };
  },
};
