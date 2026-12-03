'use client';

import { toast as sonner } from 'sonner';

import { TABLET, useMinWidth } from '../../hooks/use-min-width';
import { Toaster as ToasterPrimitive } from '../../primitives/sonner';

// Success toasts (AD-TOAST-01 · AD-A11Y-04 · design D10): 4 s, one at a time, at the bottom above the
// bottom navigation below 768 px and top-right from 768 px, announced through the polite live region
// of the toaster. Errors that need action stay inline (AD-FORM-04); `success` may carry one action button
// (AD-WEB-01 *View on website*). `warning` is the same toast in the warning tone, for a note that never
// blocks the action just done (add-product-lines design D14 · add-stock-levels-usage design D14: "Only 5 in
// stock at Point 3.0").

const DURATION_MS = 4_000;
/** Above the 64 px bottom navigation, with the 16 px gutter (AD-LAY-03 · AD-VIS-07). */
const ABOVE_BOTTOM_NAV = 'calc(4rem + 1rem + env(safe-area-inset-bottom))';

/** A link-like action beside the sentence ("View on website" — AD-WEB-01); pressing it dismisses the toast. */
export interface ToastAction {
  readonly label: string;
  readonly onPress: () => void;
}

export const toast = {
  /**
   * Shows a translated success sentence ("Booking saved"); the toast before it goes away. An optional
   * `action` adds one button after the sentence (add-website-management design D15 — *View on website*).
   */
  success(text: string, action?: ToastAction): void {
    sonner.dismiss();
    sonner.success(text, {
      duration: DURATION_MS,
      ...(action === undefined
        ? {}
        : { action: { label: action.label, onClick: () => action.onPress() } }),
    });
  },
  /** Shows a translated warning sentence in the warning tone; same time, place and one-at-a-time rule. */
  warning(text: string): void {
    sonner.dismiss();
    sonner.warning(text, { duration: DURATION_MS });
  },
};

export function Toaster() {
  const wide = useMinWidth(TABLET);
  return (
    <ToasterPrimitive
      position={wide ? 'top-right' : 'bottom-center'}
      offset={wide ? '1.5rem' : { bottom: ABOVE_BOTTOM_NAV }}
      mobileOffset={{ bottom: ABOVE_BOTTOM_NAV }}
      visibleToasts={1}
      duration={DURATION_MS}
    />
  );
}
