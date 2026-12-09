'use client';

// First: Zod 4 probes for `eval` when a schema is built (the draft's, the options answer's), and the site's content-security
// policy reports that probe as a violation on every page, since this chunk loads at idle (lib/zod-jitless.ts).
import '../../../lib/zod-jitless';

import { useRouter } from 'next/navigation';
import { NextIntlClientProvider, useMessages, useTranslations } from 'next-intl';
import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { loadBookMessages } from '@point/i18n/book';
import type { Locale } from '@point/i18n';
import { localized, systemStatusSchema, type PublicBranchSummary } from '@point/shared';
import { Button, Dialog, QueryProvider } from '@point/ui';

import { closeAddress, restoreAddress, writeAddress } from '../../../lib/site/booking/address';
import { isBookingOpen, useAddress } from '../../../lib/site/booking/open-state';
import { draftHasContent, useBookingDraft } from '../../../lib/site/booking/draft';
import { usePublicOptions } from '../../../lib/site/booking/options';
import { summaryModel } from '../../../lib/site/booking/summary-model';
import { isUnavailable, publicApi } from '../../../lib/site/booking/public-api';
import {
  firstStep,
  missingFor,
  nextStep,
  type BookingStep,
  type ModalStep,
} from '../../../lib/site/booking/steps';
import {
  hasChoices,
  parseSelection,
  type BookingSelection,
} from '../../../lib/site/booking/url-state';
import { BookingModal } from './BookingModal';
import { BranchStep } from './BranchStep';
import { BookingFlowContext } from './flow-context';
import { ServicesStep } from './ServicesStep';
import { UnavailablePanel } from './UnavailablePanel';
import type { BookingSummaryModel, SummaryRow } from './BookingSummary';

// The booking modal with its state (FE-BK-00 · FE-BK-12 · design D12): the choices live in the address
// (`parseSelection` / `writeAddress`) and are copied to the tab's draft; the step is the modal's own. It is the lazily
// loaded chunk the host imports. Closing with something chosen or typed asks "Leave booking?"; so does Back. Reopening
// an empty modal over a saved draft asks "Continue your booking?". The steps themselves (B2 – B3) render into the
// frame's body; this file decides only the frame, the questions.
export function BookingFlow(
  props: Readonly<{ locale: Locale; branches: readonly PublicBranchSummary[] }>,
) {
  // The `book` texts come with this chunk, not with the page (FE-PERF-01): read here, merged over the page's.
  const book = use(loadBookMessages(props.locale));
  const page = useMessages();
  const messages = useMemo(() => ({ ...page, book }), [page, book]);
  return (
    <NextIntlClientProvider locale={props.locale} messages={messages} timeZone="Asia/Yangon">
      <QueryProvider>
        <BookingFlowInner {...props} />
      </QueryProvider>
    </NextIntlClientProvider>
  );
}

function BookingFlowInner({
  locale,
  branches,
}: Readonly<{ locale: Locale; branches: readonly PublicBranchSummary[] }>) {
  const t = useTranslations('book');
  const router = useRouter();
  const { pathname, search } = useAddress();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const selection = useMemo(() => parseSelection(params), [params]);
  const open = isBookingOpen(pathname, params, locale);
  const known = useMemo(() => branches.map((branch) => branch.code), [branches]);
  const { draft, update, select, clear } = useBookingDraft();

  const [step, setStep] = useState<ModalStep>(() => firstStep(selection, known));
  const [asking, setAsking] = useState<'leave' | 'resume' | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const decided = useRef(false);
  const leaving = useRef(false);

  // The latest values, for the Back listener (it must not re-subscribe on every keystroke).
  const latest = useRef({ selection, typed: false });
  latest.current = {
    selection,
    typed: draft !== null && draftHasContent(draft) && !hasChoices(selection),
  };
  const worthKeeping = hasChoices(selection) || latest.current.typed;

  // Once the draft is read: an empty address over a saved draft asks to continue; anything else saves the address
  // (the draft follows the address, never the other way round).
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const ready = draft !== null;
  useEffect(() => {
    if (!ready) return;
    if (!decided.current) {
      decided.current = true;
      const saved = draftRef.current?.selection;
      if (!hasChoices(selection) && saved !== undefined && hasChoices(saved)) {
        setAsking('resume');
        return;
      }
    }
    if (asking === null) select(selection);
  }, [ready, selection, asking, select]);

  // FE-BK-16: maintenance mode, or a booking service that cannot be reached, replaces the steps.
  useEffect(() => {
    const controller = new AbortController();
    publicApi<unknown>('/system/status', { signal: controller.signal }).then(
      (answer) => {
        const status = systemStatusSchema.safeParse(answer);
        if (status.success && status.data.maintenance) setUnavailable(true);
      },
      (error: unknown) => {
        if (isUnavailable(error)) setUnavailable(true);
      },
    );
    return () => controller.abort();
  }, []);
  const reportError = useCallback((error: unknown) => {
    if (isUnavailable(error)) setUnavailable(true);
  }, []);

  const close = useCallback(() => {
    leaving.current = true;
    if (pathname === `/${locale}/book`) {
      const code = selection.branch;
      const listed = branches.some((branch) => branch.code === code);
      router.replace(listed ? `/${locale}/branches/${code}` : `/${locale}`);
      return;
    }
    closeAddress();
  }, [pathname, locale, selection.branch, branches, router]);

  // Back with something chosen: stay, put the address back and ask (FE-BK-00).
  useEffect(() => {
    const onPop = () => {
      const now = window.location;
      const stillOpen = isBookingOpen(now.pathname, new URLSearchParams(now.search), locale);
      if (stillOpen || leaving.current || now.pathname !== pathname) return;
      const { selection: last, typed } = latest.current;
      if (!hasChoices(last) && !typed) return;
      restoreAddress(last);
      setAsking('leave');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [locale, pathname]);

  const requestClose = () => (worthKeeping ? setAsking('leave') : close());

  const choose = (next: BookingSelection) => writeAddress(next);
  const goTo = (to: ModalStep) => setStep(to);
  const missing = missingFor(step, selection);
  const optionsQuery = usePublicOptions(
    selection.branch !== null && known.includes(selection.branch) ? selection.branch : null,
    selection.location,
  );
  const model = summaryModel({
    locale,
    selection,
    options: optionsQuery.data,
    branchName: (() => {
      const branch = branches.find((candidate) => candidate.code === selection.branch);
      return branch === undefined ? null : localized(branch, 'name', locale);
    })(),
  });
  const onChange = (row: SummaryRow) => goTo(row);

  return (
    <>
      <BookingModal
        open={open}
        step={step}
        onStepPress={(to: BookingStep) => goTo(to)}
        onRequestClose={requestClose}
        summary={{
          locale,
          model,
          missing,
          onChange,
          onContinue: () => {
            const next = nextStep(step);
            if (next !== null) goTo(next);
          },
        }}
      >
        <BookingFlowContext.Provider
          value={{ locale, branches, selection, choose, goTo, unavailable: reportError }}
        >
          {unavailable ? (
            <UnavailablePanel locale={locale} branches={branches} />
          ) : step === 'branch' ? (
            <BranchStep />
          ) : step === 'services' ? (
            <ServicesStep />
          ) : null}
        </BookingFlowContext.Provider>
      </BookingModal>
      <Dialog
        open={asking === 'leave'}
        onOpenChange={(next) => (next ? undefined : setAsking(null))}
        role="alertdialog"
        title={t('leave.title')}
        description={t('leave.body')}
        footer={
          <>
            <Button onClick={() => setAsking(null)}>{t('leave.keep')}</Button>
            <Button
              variant="primary"
              onClick={() => {
                setAsking(null);
                close();
              }}
            >
              {t('leave.leave')}
            </Button>
          </>
        }
      />
      <Dialog
        open={asking === 'resume'}
        onOpenChange={(next) => (next ? undefined : setAsking(null))}
        role="alertdialog"
        title={t('resume.title')}
        description={t('resume.body')}
        footer={
          <>
            <Button
              onClick={() => {
                clear();
                setAsking(null);
              }}
            >
              {t('resume.fresh')}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                if (draft !== null) {
                  choose(draft.selection);
                  setStep(firstStep(draft.selection, known));
                }
                setAsking(null);
              }}
            >
              {t('resume.continue')}
            </Button>
          </>
        }
      />
    </>
  );
}
