'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, type ReactNode } from 'react';

import { Dialog, Stepper, type Step } from '@point/ui';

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
  const heading = useRef<HTMLHeadingElement>(null);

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
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? undefined : onRequestClose())}
      title={t(`steps.${step}`)}
      size="wide"
      headingRef={heading}
      footer={<SummaryBar {...summary} />}
    >
      <div data-slot="booking-modal" className="flex min-h-0 flex-1 flex-col gap-4">
        {step === 'branch' ? null : (
          <Stepper
            steps={steps}
            onStepPress={(key) => (isBookingStep(key) ? onStepPress(key) : undefined)}
          />
        )}
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_20rem]">
          <section className="min-w-0">{children}</section>
          <SummaryPanel {...summary} />
        </div>
      </div>
    </Dialog>
  );
}
