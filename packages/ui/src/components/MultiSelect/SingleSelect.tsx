'use client';

import { ChevronDown } from 'lucide-react';
import { useState } from 'react';

import { Popover, PopoverContent, PopoverTrigger } from '../../primitives/popover';
import { Button } from '../Button/Button';
import { ChoiceGroup, type ChoiceOption } from '../ChoiceGroup/ChoiceGroup';

// One choice among the options of a filter or a view, in a header (AD-CAL-06 employee select · AD-A11Y-05 ·
// D-UX-02 — existing tokens only): a trigger button that shows the chosen option's text and opens a popover with
// the ChoiceGroup (radio rows up to 7 options, a searchable list beyond — AD-FORM-14). Choosing closes it.

export interface SingleSelectProps<V extends string = string> {
  /** Translated name of the select — the group's name. */
  readonly label: string;
  readonly options: readonly ChoiceOption<V>[];
  readonly value: V | null;
  readonly onChange: (value: V) => void;
  readonly 'data-testid'?: string;
}

export function SingleSelect<V extends string = string>({
  label,
  options,
  value,
  onChange,
  'data-testid': testId,
}: SingleSelectProps<V>) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((option) => option.value === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          icon={<ChevronDown aria-hidden />}
          aria-label={chosen === undefined ? label : `${label}: ${chosen.label}`}
          data-testid={testId}
        >
          {chosen?.label ?? label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <ChoiceGroup
          aria-label={label}
          options={options}
          value={value}
          onChange={(next) => {
            onChange(next);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
