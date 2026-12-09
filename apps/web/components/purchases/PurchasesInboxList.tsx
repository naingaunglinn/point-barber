'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { type PurchaseListItem, moneyFromWire } from '@point/shared';
import { Button, ErrorState } from '@point/ui';

import { screenProblem } from '../../lib/pos/problem';
import { useWaitingPurchases } from '../../lib/purchases/inbox';
import { type PurchaseFormatters, usePurchaseFormatters } from '../../lib/purchases/format';
import { usePurchase } from '../../lib/purchases/queries';
import { useGrantsMe } from '../../lib/session/grants';
import { PurchasePostDialog } from './PurchasePostDialog';

// The list of the *Purchases* tab (add-purchases spec "The Approvals inbox lists purchases waiting to post" ·
// AD-NTF-04 · design D11 · PU7 ★): one row per purchase waiting — branches, lines, total and the request time
// ("Point 3.0 · 2 line(s) · 85,000 Ks · sent 9:15 AM") — and **Post**, which opens the post confirmation of the
// purchase page (`PurchasePostDialog`, the same dialog). The row's data is the list item; the dialog loads the
// purchase itself, so its totals are the live ones, and a 409 `total_changed` shows the new rows in it.

const NOTHING = '—';

/** The post confirmation of one purchase, loaded when Post is pressed. */
function PostFromInbox({
  id,
  words,
  onClose,
}: Readonly<{ id: string; words: PurchaseFormatters; onClose: () => void }>) {
  const query = usePurchase(id);
  if (query.data === undefined) return null;
  return (
    <PurchasePostDialog
      purchase={query.data}
      words={words}
      onReload={() => query.refetch()}
      onPosted={onClose}
      onClose={onClose}
    />
  );
}

function WaitingRow({
  item,
  words,
}: Readonly<{ item: PurchaseListItem; words: PurchaseFormatters }>) {
  const t = useTranslations('purchases');
  const [posting, setPosting] = useState(false);
  const branches = item.branch_ids
    .map((id) => words.branchName(id))
    .filter((name) => name !== undefined)
    .join(', ');
  return (
    <li
      className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3"
      data-testid={`inbox-purchase-${item.id}`}
    >
      <p data-testid={`inbox-purchase-line-${item.id}`}>
        {t('inbox.line', {
          branches,
          lines: item.line_count,
          amount:
            item.total_amount == null ? NOTHING : words.money(moneyFromWire(item.total_amount)),
          time: item.post_requested_at == null ? NOTHING : words.time(item.post_requested_at),
        })}
      </p>
      <Button
        variant="primary"
        onClick={() => setPosting(true)}
        data-testid={`inbox-purchase-post-${item.id}`}
      >
        {t('post.confirm')}
      </Button>
      {posting ? (
        <PostFromInbox id={item.id} words={words} onClose={() => setPosting(false)} />
      ) : null}
    </li>
  );
}

export function PurchasesInboxList() {
  const query = useWaitingPurchases();
  const words = usePurchaseFormatters(useGrantsMe().branches_in_scope);
  if (query.data === undefined) {
    if (!query.isError) return null;
    return <ErrorState problem={screenProblem(query.error)} onRetry={() => void query.refetch()} />;
  }
  return (
    <ul className="grid gap-3" data-testid="inbox-purchases-list">
      {query.data.map((item) => (
        <WaitingRow key={item.id} item={item} words={words} />
      ))}
    </ul>
  );
}
