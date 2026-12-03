'use client';

import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';
import { z } from 'zod';

import { isLocale } from '@point/i18n';
import { CountLimits, type CountCreate, localized } from '@point/shared';
import { Button, ChoiceGroup, DataText, Dialog, FormAlert, FormField, TextInput } from '@point/ui';

import { type Refusal, refusalOf } from '../../lib/counts/problem';
import { useStartCount } from '../../lib/counts/queries';
import { useProductCategories } from '../../lib/stock/queries';
import { useBranchName } from '../../lib/transfers/use-names';
import { ChipToggle } from '../stock/ChipToggle';

// The start dialog of the Stock counts screen (add-stock-counts spec "The Stock counts screen lists the counts and
// starts one" · design D13 · AD-STK-05 · AD-FORM-04 · AD-FORM-14 · task 6.3): *Whole branch* or *Chosen
// categories* (then the ACTIVE categories as toggles), optional notes, **Start**. A 201 opens the count; a 409
// `count_in_progress` shows "A count is already in progress at {branch}." with a link to that count (the id is in
// the problem's `context`); a 422 `nothing_to_count` is the message at the category field.

type Scope = 'whole' | 'categories';
const countContext = z.object({ count_id: z.string() });

export interface StartCountDialogProps {
  readonly branchId: string;
  readonly onClose: () => void;
  /** The new count's page. */
  readonly onStarted: (countId: string) => void;
}

export function StartCountDialog({ branchId, onClose, onStarted }: StartCountDialogProps) {
  const t = useTranslations('stock.counts');
  const tCommon = useTranslations('common.action');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const branchName = useBranchName();
  const categories = useProductCategories();
  const start = useStartCount();
  const [scope, setScope] = useState<Scope>('whole');
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [notes, setNotes] = useState('');
  const [missing, setMissing] = useState(false);
  const [alert, setAlert] = useState<Refusal | null>(null);

  const toggle = (id: string) => {
    setMissing(false);
    setAlert(null);
    setChosen((now) => (now.includes(id) ? now.filter((other) => other !== id) : [...now, id]));
  };

  const submit = async () => {
    if (scope === 'categories' && chosen.length === 0) {
      setMissing(true);
      return;
    }
    setAlert(null);
    const body: CountCreate = {
      branch_id: branchId,
      ...(scope === 'categories' ? { category_ids: [...chosen] } : {}),
      ...(notes.trim() === '' ? {} : { notes: notes.trim() }),
    };
    try {
      const count = await start.mutateAsync(body);
      onStarted(count.id);
    } catch (error) {
      setAlert(refusalOf(error));
    }
  };

  const running =
    alert?.code === 'count_in_progress' ? countContext.safeParse(alert.context) : null;
  const categoryError = missing
    ? { code: 'required' }
    : alert?.code === 'nothing_to_count'
      ? { code: 'nothing_to_count' }
      : undefined;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('start')}
      footer={
        <>
          <Button onClick={onClose}>{tCommon('cancel')}</Button>
          <Button
            variant="primary"
            loading={start.isPending}
            onClick={() => void submit()}
            data-testid="count-start-confirm"
          >
            {t('startDialog.confirm')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4" data-testid="start-count-dialog">
        {alert === null || alert.code === 'nothing_to_count' ? null : alert.code ===
          'count_in_progress' ? (
          <div
            role="alert"
            className="grid gap-1 rounded-md border border-destructive p-3 text-sm text-destructive"
            data-testid="count-in-progress"
          >
            <p>{t('inProgress', { branch: branchName(branchId) })}</p>
            {running?.success === true ? (
              <Link
                href={`/stock/counts/${running.data.count_id}`}
                className="font-semibold underline"
                onClick={onClose}
                data-testid="count-in-progress-link"
              >
                {t('inProgressOpen')}
              </Link>
            ) : null}
          </div>
        ) : (
          <FormAlert problem={alert} data-testid="count-start-alert" />
        )}
        <ChoiceGroup<Scope>
          label={t('startDialog.scope')}
          value={scope}
          onChange={(value) => {
            setScope(value);
            setMissing(false);
            setAlert(null);
          }}
          options={[
            { value: 'whole', label: t('scope.whole'), testId: 'count-scope-whole' },
            { value: 'categories', label: t('scope.categories'), testId: 'count-scope-categories' },
          ]}
        />
        {scope === 'categories' ? (
          <FormField label={t('startDialog.categories')} required {...errorProp(categoryError)}>
            {() => (
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label={t('startDialog.categories')}
                data-testid="count-categories"
              >
                {(categories.data ?? []).map((category) => (
                  <ChipToggle
                    key={category.id}
                    pressed={chosen.includes(category.id)}
                    onPress={() => toggle(category.id)}
                    testId={`count-category-${category.id}`}
                  >
                    <DataText>{localized(category, 'name', locale)}</DataText>
                  </ChipToggle>
                ))}
              </div>
            )}
          </FormField>
        ) : null}
        <FormField label={t('startDialog.notes')}>
          {(control) => (
            <TextInput
              {...control}
              value={notes}
              onChange={setNotes}
              multiline
              maxLength={CountLimits.NOTES_MAX}
            />
          )}
        </FormField>
      </div>
    </Dialog>
  );
}

/** `error` as an optional prop, so `exactOptionalPropertyTypes` accepts an absent error. */
const errorProp = (error: { code: string } | undefined) => (error === undefined ? {} : { error });
