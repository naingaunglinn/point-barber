'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

import type { MovementReference as Reference } from '@point/shared';
import { DataText } from '@point/ui';

import { referenceHref } from '../../lib/stock/movement-reference';

// The reference of a movement (design D14): its label — a receipt or RF number, an invoice reference, a route
// "B1 → B3" — as a link to the document where the document has a page; a count has no label, so the link
// names the kind ("Stock count"). A usage or a manual adjustment has no reference: a dash.

const NOTHING = '–';

export function MovementReference({ reference }: { readonly reference: Reference | null }) {
  const t = useTranslations('stock.movements.reference');
  if (reference === null) return <span>{NOTHING}</span>;
  const text = reference.label ?? t(reference.type);
  const href = referenceHref(reference);
  if (href === null) return <DataText>{text}</DataText>;
  return (
    <Link
      href={href}
      className="font-semibold underline underline-offset-2"
      data-testid={`movement-reference-${reference.type}`}
      // The row opens the drawer on a press; the link goes to the document.
      onClick={(event) => event.stopPropagation()}
    >
      <DataText>{text}</DataText>
    </Link>
  );
}
