'use client';

import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';

import { EMPTY_SELECTION, hasChoices, type BookingSelection } from './url-state';

// An unfinished booking kept on the tab (FE-BK-12 · ADR-004 · owner PB-H = A, 17/Nov/2026): the choices, the
// name, phone, address and note, and the one token of the attempt, in the tab's session storage — so a refresh or
// a reopened modal keeps them. The confirmation page removes it when its token equals the draft's (task 11.3).
export const DRAFT_KEY = 'point.booking.draft';

const selectionSchema = z.object({
  branch: z.string().nullable(),
  services: z.array(z.string()),
  options: z.array(z.string().nullable()),
  barber: z.string().nullable(),
  location: z.enum(['shop', 'home']),
  date: z.string().nullable(),
  time: z.string().nullable(),
});

const draftSchema = z.object({
  selection: selectionSchema,
  name: z.string(),
  phone: z.string(),
  address: z.string(),
  note: z.string(),
  /** The token of the booking attempt, once one was sent; kept until the confirmation page opens. */
  token: z.string().nullable(),
});

// The selection is read-only in the app (url-state), the parsed one has plain arrays: both fit this type.
export type BookingDraft = Omit<z.infer<typeof draftSchema>, 'selection'> & {
  readonly selection: BookingSelection;
};

export const EMPTY_DRAFT: BookingDraft = {
  selection: EMPTY_SELECTION,
  name: '',
  phone: '',
  address: '',
  note: '',
  token: null,
};

export function readDraft(storage: Storage = window.sessionStorage): BookingDraft | null {
  try {
    const text = storage.getItem(DRAFT_KEY);
    if (text === null) return null;
    const parsed = draftSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeDraft(draft: BookingDraft, storage: Storage = window.sessionStorage): void {
  try {
    storage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Storage is full or blocked: the booking still works from the address and the screen.
  }
}

/** Removes the draft when `token` is its token (the booking page), or whatever it holds when `token` is omitted. */
export function removeDraft(token?: string, storage: Storage = window.sessionStorage): void {
  try {
    if (token !== undefined && readDraft(storage)?.token !== token) return;
    storage.removeItem(DRAFT_KEY);
  } catch {
    // Nothing to remove.
  }
}

/** Something worth continuing: a choice or any typed detail. */
export const draftHasContent = (draft: BookingDraft): boolean =>
  hasChoices(draft.selection) ||
  [draft.name, draft.phone, draft.address, draft.note].some((text) => text.trim() !== '');

export interface UseBookingDraft {
  /** `null` until the browser has read the storage (the server render and the first client render). */
  readonly draft: BookingDraft | null;
  readonly update: (patch: Partial<BookingDraft>) => void;
  readonly select: (selection: BookingSelection) => void;
  readonly clear: () => void;
}

export function useBookingDraft(): UseBookingDraft {
  const [draft, setDraft] = useState<BookingDraft | null>(null);
  useEffect(() => setDraft(readDraft() ?? EMPTY_DRAFT), []);

  const update = useCallback((patch: Partial<BookingDraft>) => {
    setDraft((current) => {
      const next = { ...(current ?? EMPTY_DRAFT), ...patch };
      writeDraft(next);
      return next;
    });
  }, []);
  const select = useCallback((selection: BookingSelection) => update({ selection }), [update]);
  const clear = useCallback(() => {
    removeDraft();
    setDraft(EMPTY_DRAFT);
  }, []);
  return { draft, update, select, clear };
}
