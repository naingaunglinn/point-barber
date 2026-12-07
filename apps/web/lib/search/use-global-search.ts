'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { type GlobalSearchResult, normalizeMyanmarText } from '@point/shared';

import { api } from '../api/client';
import { searchKeys } from './search.keys';

// The search box's server state (add-global-search design D4 · owner GS5 · AD-L10N-07 · AD-NAV-05): the text
// goes through `normalizeMyanmarText` (a Zawgyi keyboard is sent as Unicode — nothing is confirmed or saved),
// no request is sent under two trimmed characters, one is sent 300 ms after the last change (or at once on
// Enter), and only the answer to the text now typed is ever shown — a new text never shows the old results.

export const SEARCH_MIN_CHARS = 2;
export const SEARCH_DEBOUNCE_MS = 300;

export interface GlobalSearchState {
  /** The text as it is sent: Unicode, trimmed. */
  readonly text: string;
  /** Long enough to be searched. */
  readonly searchable: boolean;
  /** Waiting for the pause (or Enter), or for the answer. */
  readonly loading: boolean;
  readonly error: unknown;
  /** The answer to `text` itself; undefined before it, and for any other text. */
  readonly result: GlobalSearchResult | undefined;
  /** Enter: send now. */
  readonly submit: () => void;
  /** Retry the failed request — the same one. */
  readonly retry: () => void;
}

export function useGlobalSearch(typed: string): GlobalSearchState {
  const text = normalizeMyanmarText(typed).text.trim();
  const searchable = text.length >= SEARCH_MIN_CHARS;
  const [sent, setSent] = useState('');

  useEffect(() => {
    if (!searchable) {
      setSent('');
      return undefined;
    }
    const timer = setTimeout(() => setSent(text), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, searchable]);

  const query = useQuery({
    queryKey: searchKeys.result(sent),
    queryFn: () => api<GlobalSearchResult>(`/search?q=${encodeURIComponent(sent)}`),
    enabled: sent !== '',
    staleTime: 0,
    retry: false,
  });
  const current = searchable && sent === text;
  return {
    text,
    searchable,
    loading: searchable && (!current || query.isPending),
    error: current ? query.error : null,
    result: current ? query.data : undefined,
    submit: () => {
      if (searchable) setSent(text);
    },
    retry: () => void query.refetch(),
  };
}
