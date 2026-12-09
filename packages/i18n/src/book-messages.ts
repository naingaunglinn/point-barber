import type { Locale } from './config';
import type { Messages } from './messages';

// The `book` texts of the public booking modal (FE-PERF-01 · design D12) are a chunk of their own: the site layout does
// not send them to every page, and the modal's lazy chunk reads them here when it opens. One promise per language.
const loading = new Map<Locale, Promise<Messages['book']>>();

export function loadBookMessages(locale: Locale): Promise<Messages['book']> {
  let found = loading.get(locale);
  if (found === undefined) {
    found = (
      locale === 'my' ? import('../messages/my/book.json') : import('../messages/en/book.json')
    ).then((module) => module.default);
    loading.set(locale, found);
  }
  return found;
}
