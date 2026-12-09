'use client';

import { createContext, useContext } from 'react';

import type { Locale } from '@point/i18n';
import type { PublicBranchSummary } from '@point/shared';

import type { ModalStep } from '../../../lib/site/booking/steps';
import type { BookingSelection } from '../../../lib/site/booking/url-state';

// What the steps of the booking modal share (design D12): the page language, the public branches the frame already
// loaded, the choices in the address and the ways to change them — `choose` rewrites the address with
// `replaceState` (never a new history entry), `goTo` moves the step — and `unavailable`, which any step calls when
// the booking service answers 503 `maintenance` / `captcha_unavailable` or cannot be reached (FE-BK-16).
export interface BookingFlowValue {
  readonly locale: Locale;
  readonly branches: readonly PublicBranchSummary[];
  readonly selection: BookingSelection;
  readonly choose: (next: BookingSelection) => void;
  readonly goTo: (step: ModalStep) => void;
  readonly unavailable: (error: unknown) => void;
}

export const BookingFlowContext = createContext<BookingFlowValue | null>(null);

export function useBookingFlow(): BookingFlowValue {
  const value = useContext(BookingFlowContext);
  if (value === null) throw new Error('A booking step needs the BookingFlow');
  return value;
}
