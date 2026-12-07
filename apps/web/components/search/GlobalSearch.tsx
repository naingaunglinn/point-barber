'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  type FocusEvent,
  type KeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { MeResponse } from '@point/shared';
import { Button, ErrorState, SearchInput, Sheet, Skeleton } from '@point/ui';

import { screenProblem } from '../../lib/pos/problem';
import { resultAddress } from '../../lib/search/open-result';
import { recentSearches, rememberSearch } from '../../lib/search/recent';
import { useGlobalSearch } from '../../lib/search/use-global-search';
import { ME_QUERY_KEY } from '../../lib/session/use-me';
import { type SearchOption, SearchResults, searchGroups } from './SearchResults';

// The search box of the staff app (add-global-search design D4 · AD-NAV-05 · AD-LAY-01 · AD-A11Y-04 · owner GS5 /
// GS-B): a combobox over the grouped results. From 768 px it is the field of the top bar, with the results in a
// panel under it and Ctrl + K / ⌘ + K moving the focus into it; below 768 px a search button opens the same box
// full screen. Empty and focused, it lists the recent searches of this tab. The texts: `search.*`, the shared
// `common.search.placeholder`, `common.error.*`.

const DESKTOP_QUERY = '(min-width: 768px)';

type Variant = 'bar' | 'sheet';

interface SearchBoxProps {
  readonly variant: Variant;
  /** The box is done: a result was opened. */
  readonly onDone?: () => void;
  /** The bar's field, for the keyboard shortcut. */
  readonly inputRef?: (element: HTMLInputElement | null) => void;
}

function SearchBox({ variant, onDone, inputRef }: SearchBoxProps) {
  const t = useTranslations('search');
  const tCommon = useTranslations('common.search');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // The signed-in user, read from the cache the session layer filled — no second subscription to `/me`
  // (it would load `/me` again on every mount and focus).
  const userId = useQueryClient().getQueryData<MeResponse>(ME_QUERY_KEY)?.user.id;
  const listboxId = useId();
  const container = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(variant === 'sheet');
  const [active, setActive] = useState(-1);
  const search = useGlobalSearch(typed);

  const groups = useMemo(
    () => (search.result === undefined ? [] : searchGroups(search.result)),
    [search.result],
  );
  const options = useMemo(() => groups.flatMap((entry) => entry.options), [groups]);
  const optionId = (index: number) => `${listboxId}-option-${index}`;
  const recents = typed.trim() === '' && userId !== undefined ? recentSearches(userId) : [];

  const choose = (option: SearchOption) => {
    if (userId !== undefined) rememberSearch(userId, search.text);
    router.push(resultAddress(option.kind, option.id, { pathname, search: params.toString() }));
    setTyped('');
    setActive(-1);
    setOpen(variant === 'sheet');
    onDone?.();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (options.length === 0) return;
      const last = options.length - 1;
      setActive((now) =>
        event.key === 'ArrowDown' ? (now >= last ? 0 : now + 1) : now <= 0 ? last : now - 1,
      );
    } else if (event.key === 'Enter') {
      const option = options[active];
      if (option === undefined) return;
      event.preventDefault();
      choose(option);
    } else if (event.key === 'Escape') {
      setOpen(false);
      setActive(-1);
    }
  };
  const onBlur = (event: FocusEvent<HTMLInputElement>) => {
    if (variant === 'bar' && !container.current?.contains(event.relatedTarget)) setOpen(false);
  };

  let panel = null;
  if (recents.length > 0) {
    panel = (
      <ul className="grid gap-1" data-testid="search-recent">
        {recents.map((text, index) => (
          <li key={text}>
            <Button
              variant="ghost"
              data-testid={`search-recent-${String(index)}`}
              onClick={() => {
                setTyped(text);
                setActive(-1);
              }}
            >
              {text}
            </Button>
          </li>
        ))}
      </ul>
    );
  } else if (search.searchable) {
    if (search.error !== null && search.error !== undefined) {
      panel = <ErrorState problem={screenProblem(search.error)} onRetry={search.retry} />;
    } else if (search.loading) {
      panel = <Skeleton shape="row" count={3} />;
    } else if (options.length === 0) {
      panel = (
        <p className="px-3 py-4 text-sm text-muted-foreground" data-testid="search-empty">
          {t('empty', { q: search.text })}
        </p>
      );
    } else {
      panel = (
        <SearchResults
          groups={groups}
          activeIndex={active}
          listboxId={listboxId}
          optionId={optionId}
          onChoose={choose}
        />
      );
    }
  }
  const expanded = open && panel !== null;

  return (
    <div ref={container} className="relative" data-testid={`global-search-${variant}`}>
      <SearchInput
        value={typed}
        onChange={(next) => {
          setTyped(next);
          setActive(-1);
          setOpen(true);
        }}
        onSearch={() => search.submit()}
        placeholder={tCommon('placeholder')}
        inputRef={inputRef}
        combobox={{
          expanded,
          controls: listboxId,
          ...(active >= 0 && options[active] !== undefined
            ? { activeDescendant: optionId(active) }
            : {}),
          onKeyDown,
          onFocus: () => setOpen(true),
          onBlur,
        }}
      />
      {expanded ? (
        <div
          className={
            variant === 'bar'
              ? 'absolute end-0 top-full z-50 mt-1 max-h-[70dvh] w-[28rem] max-w-[90vw] overflow-y-auto rounded-md border border-border bg-popover p-2 text-popover-foreground shadow-md'
              : 'mt-3'
          }
          data-testid="global-search-panel"
        >
          {panel}
        </div>
      ) : null}
    </div>
  );
}

/** The `search` slot of the AppShell (from 768 px): the field of the top bar and the Ctrl + K shortcut. */
export function GlobalSearch() {
  const field = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      // Below 768 px this field is hidden (the search button is the way in); a dialog open keeps its keys.
      if (!window.matchMedia(DESKTOP_QUERY).matches) return;
      if (document.querySelector('[role="dialog"]') !== null) return;
      event.preventDefault();
      field.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return (
    <SearchBox
      variant="bar"
      inputRef={(element) => {
        field.current = element;
      }}
    />
  );
}

/** The `mobileSearch` slot (below 768 px): the search button and the full-screen search it opens. */
export function GlobalSearchButton() {
  const t = useTranslations('search');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        iconOnly
        icon={<Search />}
        aria-label={t('open')}
        data-testid="global-search-button"
        onClick={() => setOpen(true)}
      />
      <Sheet open={open} onOpenChange={setOpen} title={t('open')} focusFirstField>
        {open ? <SearchBox variant="sheet" onDone={() => setOpen(false)} /> : null}
      </Sheet>
    </>
  );
}
