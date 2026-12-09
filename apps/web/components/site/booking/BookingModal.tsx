'use client';

import { useTranslations } from 'next-intl';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';

import { X } from 'lucide-react';

import { Button, Stepper, type Step } from '@point/ui';

import {
  BOOKING_STEPS,
  isBookingStep,
  type BookingStep,
  type ModalStep,
} from '../../../lib/site/booking/steps';
import { SummaryBar, SummaryPanel, type BookingSummaryProps } from './BookingSummary';

// The booking modal's frame (FE-BK-00 · FE-CMP-02b · FE-A11Y-03 · design D12): a centred dialog from 768 px (1,040 px
// wide, at most 90 vh, the steps left and the summary right) and a full-screen sheet below, with the step indicator
// and ✕ in a sticky header and the summary bar sticky at the bottom. Focus goes into the dialog on open, stays
// inside, returns to the control that opened it, and moves to the step heading on each step change. ✕, Esc and the
// scrim all ask `onRequestClose`, which decides whether the leave question comes first. The steps are the
// `children`; the frame knows no endpoint.
export interface BookingModalProps {
  readonly open: boolean;
  readonly step: ModalStep;
  /** A done step of the breadcrumb was pressed. */
  readonly onStepPress: (step: BookingStep) => void;
  /** ✕, Esc, the scrim. */
  readonly onRequestClose: () => void;
  readonly summary: BookingSummaryProps;
  /** The step's content (the steps arrive with B2 – B3). */
  readonly children?: ReactNode;
}

const stepState = (index: number, current: number): Step['state'] =>
  index < current ? 'done' : index === current ? 'current' : 'todo';

export function BookingModal({
  open,
  step,
  onStepPress,
  onRequestClose,
  summary,
  children,
}: Readonly<BookingModalProps>) {
  const t = useTranslations('book');
  const common = useTranslations('common');
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    // Before Radix moves the focus inside: the control that opened the modal gets it back on close.
    if (open && document.activeElement instanceof HTMLElement)
      opener.current = document.activeElement;
  }, [open]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
  }, [step]);

  const current = step === 'branch' ? -1 : BOOKING_STEPS.indexOf(step);
  const steps: Step[] = BOOKING_STEPS.map((key, index) => ({
    key,
    label: t(`steps.${key}`),
    state: stepState(index, current),
  }));

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => (next ? undefined : onRequestClose())}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/40" />
        <DialogPrimitive.Content
          data-slot="booking-modal"
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener.current?.focus();
            opener.current = null;
          }}
          className="fixed inset-0 z-50 flex h-dvh w-full flex-col bg-background text-base text-foreground outline-none md:inset-auto md:top-1/2 md:left-1/2 md:h-auto md:max-h-[90vh] md:max-w-[1040px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl"
        >
          <header className="flex shrink-0 items-start gap-3 border-b border-border px-4 py-3">
            <div className="min-w-0 flex-1">
              {step === 'branch' ? null : (
                <Stepper
                  steps={steps}
                  onStepPress={(key) => (isBookingStep(key) ? onStepPress(key) : undefined)}
                />
              )}
            </div>
            <Button
              variant="ghost"
              iconOnly
              icon={<X />}
              aria-label={common('action.close')}
              onClick={onRequestClose}
            />
          </header>
          <div className="grid min-h-0 flex-1 gap-6 overflow-y-auto px-4 py-4 md:grid-cols-[minmax(0,1fr)_20rem]">
            <section className="min-w-0">
              <DialogPrimitive.Title
                ref={heading}
                tabIndex={-1}
                className="mb-4 text-xl font-bold outline-none"
              >
                {t(`steps.${step}`)}
              </DialogPrimitive.Title>
              {children}
            </section>
            <SummaryPanel {...summary} />
          </div>
          <SummaryBar {...summary} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
