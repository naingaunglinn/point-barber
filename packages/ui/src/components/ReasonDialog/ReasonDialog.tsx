'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useState, type ReactNode } from 'react';

import { localized } from '@point/shared';

import { useFormat } from '../../providers/format';
import { Button } from '../Button/Button';
import { ChoiceGroup } from '../ChoiceGroup/ChoiceGroup';
import { Dialog } from '../Dialog/Dialog';
import { FormField } from '../FormField/FormField';
import { TextInput } from '../TextInput/TextInput';
import { FieldMessage } from '../FormField/FieldMessage';

// Every action that needs a reason (AD-RSN-01 · AD-RSN-02 · API-DATA-11 · AD-FORM-14 · design D9 /
// D10): a title made of verb and object, the consequence, the reason control of its source — the
// admin's master list, a preset code list, or free text — a note, the confirm button with the verb, and
// "Keep" / "Go back". Up to 7 reasons are a radio group, 8 or more a searchable combobox (ChoiceGroup,
// named by the title). Confirming without
// a reason, or without a note the reason needs, shows `error.reason_required` and keeps the dialog
// open. The result is the generic `{ reason_id?, reason_code?, note? }`; the calling screen maps it to
// the field its endpoint defines (API Part 4: `reason`, `added_reason`, `override_reason` …).
// A free-text reason that may stay empty is `source: { type: 'free' }` with `note: 'optional'`; a screen
// may name the note (`noteLabel`), cap it (`noteMaxLength`), name the cancel button (`keepLabel`) and
// show a refusal of its request inside the dialog (`alert`). After an `onConfirm` that returns a
// promise, the choice and the note stay while the dialog stays open (a refusal) and are cleared when it
// closes.

export interface MasterReason {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly requires_note: boolean;
}

export interface PresetReason {
  readonly code: number;
  /** The constant name; its label is `reason.<name>`. */
  readonly name: string;
  readonly requiresNote: boolean;
}

export type ReasonSource =
  | { readonly type: 'master'; readonly options: readonly MasterReason[] }
  | { readonly type: 'preset'; readonly options: readonly PresetReason[] }
  | { readonly type: 'free' };

export interface ReasonResult {
  readonly reason_id?: string;
  readonly reason_code?: number;
  /** Present when the dialog showed a note field: the text, or null when it was left empty. */
  readonly note?: string | null;
}

/**
 * `none`: no note · `optional`: always shown, required when the reason needs it · `by-reason` (default):
 * shown only when the chosen reason needs it · `required`: always shown and required.
 */
export type NoteMode = 'none' | 'optional' | 'by-reason' | 'required';

export interface ReasonDialogProps {
  readonly open: boolean;
  /** Verb and object, translated ("Cancel booking"). */
  readonly title: string;
  /** What will happen, with its numbers (translated). */
  readonly consequence: string;
  readonly source: ReasonSource;
  /** The verb again ("Cancel booking"). */
  readonly confirmLabel: string;
  readonly note?: NoteMode;
  readonly cancelLabel?: 'keep' | 'goBack';
  /** Translated text of the cancel button instead of Keep / Go back ("Keep active"). */
  readonly keepLabel?: string;
  /** Translated label of the note field; default `common.form.note`. */
  readonly noteLabel?: string;
  /** The longest note the endpoint takes. */
  readonly noteMaxLength?: number;
  /** A refusal of the confirmed request, shown at the top of the dialog (AD-FORM-04). */
  readonly alert?: ReactNode;
  /** What the action needs before its reason — a date, a count (employee status: *Last day*) — above the reason. */
  readonly children?: ReactNode;
  readonly destructive?: boolean;
  /**
   * The confirm button stays disabled while this says so, from the trimmed note typed so far (the price change:
   * Save waits for a new price and a reason). Default: never disabled — the dialog then shows
   * `error.reason_required` on a confirm without a reason.
   */
  readonly confirmDisabled?: (draft: { readonly note: string }) => boolean;
  readonly onConfirm: (result: ReasonResult) => void | Promise<unknown>;
  readonly onCancel: () => void;
}

export function ReasonDialog({
  open,
  title,
  consequence,
  source,
  confirmLabel,
  note: noteMode = 'by-reason',
  cancelLabel = 'keep',
  keepLabel,
  noteLabel,
  noteMaxLength,
  alert,
  children,
  destructive = false,
  confirmDisabled,
  onConfirm,
  onCancel,
}: ReasonDialogProps) {
  const t = useTranslations();
  const { locale } = useFormat('ReasonDialog');
  const ids = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  const [noteText, setNoteText] = useState('');
  const [showErrors, setShowErrors] = useState(false);

  const options =
    source.type === 'master'
      ? source.options.map((o) => ({
          value: o.id,
          label: localized(o, 'name', locale),
          needsNote: o.requires_note,
        }))
      : source.type === 'preset'
        ? source.options.map((o) => ({
            value: String(o.code),
            label: (t as unknown as (key: string) => string)(`reason.${o.name}`),
            needsNote: o.requiresNote,
          }))
        : [];
  const picked = options.find((o) => o.value === chosen);
  const reasonNeedsNote = picked?.needsNote ?? false;
  const free = source.type === 'free';
  const noteShown =
    free ||
    noteMode === 'required' ||
    noteMode === 'optional' ||
    (noteMode === 'by-reason' && reasonNeedsNote);
  const noteRequired = free
    ? noteMode !== 'optional'
    : noteMode === 'required' || (noteMode !== 'none' && reasonNeedsNote);
  const reasonMissing = !free && chosen === null;
  const noteMissing = noteShown && noteRequired && noteText.trim() === '';

  const reset = () => {
    setChosen(null);
    setNoteText('');
    setShowErrors(false);
  };

  // Closing clears the choice and the note, so the next opening starts empty.
  useEffect(() => {
    if (open) return;
    setChosen(null);
    setNoteText('');
    setShowErrors(false);
  }, [open]);

  const confirm = () => {
    if (reasonMissing || noteMissing) {
      setShowErrors(true);
      return undefined;
    }
    const text = noteText.trim() === '' ? null : noteText.trim();
    const result: ReasonResult = {
      ...(source.type === 'master' && chosen !== null ? { reason_id: chosen } : {}),
      ...(source.type === 'preset' && chosen !== null ? { reason_code: Number(chosen) } : {}),
      ...(noteShown ? { note: text } : {}),
    };
    const done = onConfirm(result);
    if (done instanceof Promise) return done;
    reset();
    return undefined;
  };

  const reasonError = showErrors && reasonMissing;
  const noteError = showErrors && noteMissing;
  const reasonErrorId = `${ids}-reason-error`;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        reset();
        onCancel();
      }}
      role="alertdialog"
      title={title}
      description={consequence}
      footer={
        <>
          <Button
            onClick={() => {
              reset();
              onCancel();
            }}
          >
            {keepLabel ?? t(cancelLabel === 'keep' ? 'common.action.keep' : 'common.action.goBack')}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'primary'}
            disabled={confirmDisabled?.({ note: noteText.trim() }) ?? false}
            onClick={confirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        {alert}
        {children}
        {options.length > 0 ? (
          <ChoiceGroup
            aria-label={title}
            options={options}
            value={chosen}
            onChange={setChosen}
            error={reasonError ? { code: 'reason_required' } : undefined}
          />
        ) : reasonError ? (
          <FieldMessage id={reasonErrorId}>{t('error.reason_required')}</FieldMessage>
        ) : null}
        {noteShown ? (
          // The visible label "Note" (AD-A11Y-04); the asterisk marks a note the reason needs.
          <FormField
            label={noteLabel ?? t('common.form.note')}
            required={noteRequired}
            error={noteError ? { code: 'reason_required' } : undefined}
          >
            {(control) => (
              <TextInput
                multiline
                value={noteText}
                onChange={setNoteText}
                maxLength={noteMaxLength}
                {...control}
              />
            )}
          </FormField>
        ) : null}
      </div>
    </Dialog>
  );
}
