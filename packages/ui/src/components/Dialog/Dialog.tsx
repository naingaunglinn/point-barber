'use client';

import { cn } from 'cn';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';

import {
  Dialog as DialogRoot,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../primitives/dialog';
import { Button } from '../Button/Button';
import { useDialogOverDrawer } from './overlay-stack';

// The dialog base (AD-CMP-08 · AD-A11Y-02 · design D10): centred from 768 px, a bottom sheet below;
// the focus is trapped inside, Esc closes the top overlay, and the focus returns to the control that
// opened it (Radix). ConfirmDialog and ReasonDialog are built on it. Enter / exit take the overlay
// motion tokens (200 ms, ease-out in, ease-in out; 0 ms with reduced motion — AD-VIS-09).

export interface DialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Translated title; also the dialog's accessible name. */
  readonly title: string;
  /** Translated sentence under the title; the dialog's accessible description. */
  readonly description?: ReactNode;
  readonly children?: ReactNode;
  /** The action buttons: the primary action last (AD-LAY-04). */
  readonly footer?: ReactNode;
  /** `alertdialog` for a question that needs an answer (confirm, discard). */
  readonly role?: 'dialog' | 'alertdialog';
  /**
   * `wide`: a work area that fills the screen below 768 px and is up to 1,040 px wide and 90 vh high from 768 px,
   * its body scrolling under the sticky title (the public booking modal, FE-BK-00); default: a small dialog.
   */
  readonly size?: 'default' | 'wide';
  /** The title element, focusable by script: a dialog that changes its content moves the focus to the new heading. */
  readonly headingRef?: Ref<HTMLHeadingElement>;
}

/**
 * The control that had the focus when the overlay opened gets it back on close (AD-A11Y-02). Radix
 * does this only for its own Trigger; the overlays of the system are opened by state.
 */
export function useReturnFocus(open: boolean): (event: Event) => void {
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    // Layout effects run before the overlay moves the focus inside (Radix, in a passive effect).
    if (open && document.activeElement instanceof HTMLElement)
      opener.current = document.activeElement;
  }, [open]);
  return (event) => {
    event.preventDefault();
    opener.current?.focus();
    opener.current = null;
  };
}

/** Overlay motion of the tokens (design D2 · AD-VIS-09), for every overlay of the system. */
export const OVERLAY_MOTION =
  'duration-[var(--motion-overlay)] data-open:ease-[var(--ease-enter)] data-closed:ease-[var(--ease-exit)]';

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  role = 'dialog',
  size = 'default',
  headingRef,
}: DialogProps) {
  const wide = size === 'wide';
  const t = useTranslations('common');
  useDialogOverDrawer(open);
  const returnFocus = useReturnFocus(open);
  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogContent
        role={role}
        showCloseButton={false}
        onCloseAutoFocus={returnFocus}
        {...(description === undefined ? { 'aria-describedby': undefined } : {})}
        className={cn(
          'flex flex-col gap-4 bg-background p-0 text-base text-foreground',
          wide
            ? // The whole screen below 768 px …
              'max-md:inset-0 max-md:h-dvh max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none md:max-h-[90vh] md:max-w-[1040px]'
            : // A bottom sheet below 768 px …
              'max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-b-none max-md:data-open:slide-in-from-bottom-10 max-md:data-closed:slide-out-to-bottom-10',
          // … centred from 768 px. The width changes only there: `sm:max-w-none` replaces the
          // primitive's `sm:max-w-sm`, which Tailwind places after `max-md:` and which would narrow the
          // sheet to 384 px between 640 and 767 px (workbook No 95; QrScanner does the same).
          wide ? 'sm:max-w-none' : 'sm:max-w-none md:max-w-lg',
          OVERLAY_MOTION,
        )}
      >
        <div className="flex items-start gap-2 px-4 pt-4">
          <div className="flex flex-1 flex-col gap-1">
            <DialogTitle ref={headingRef} tabIndex={-1} className="text-lg font-bold outline-none">
              {title}
            </DialogTitle>
            {description === undefined ? null : (
              <DialogDescription className="text-sm text-muted-foreground">
                {description}
              </DialogDescription>
            )}
          </div>
          <Button
            variant="ghost"
            iconOnly
            icon={<X />}
            aria-label={t('action.close')}
            onClick={() => onOpenChange(false)}
          />
        </div>
        {children === undefined ? null : (
          <div className={wide ? 'min-h-0 flex-1 overflow-y-auto px-4 pb-4' : 'px-4'}>
            {children}
          </div>
        )}
        {footer === undefined ? null : (
          <div
            className={
              // A wide dialog draws its own bottom bar (the booking summary bar); only the position is the frame's.
              wide
                ? 'shrink-0'
                : 'flex flex-col-reverse gap-2 border-t border-border px-4 py-3 md:flex-row md:justify-end'
            }
          >
            {footer}
          </div>
        )}
      </DialogContent>
    </DialogRoot>
  );
}
