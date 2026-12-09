'use client';

import { ChevronDown } from 'lucide-react';

import { Popover, PopoverContent, PopoverTrigger } from '../../primitives/popover';
import { Button } from '../Button/Button';
import { CheckboxGroup } from '../CheckboxGroup/CheckboxGroup';
import type { ChoiceOption } from '../ChoiceGroup/ChoiceGroup';

// Several choices among many options in a filter (AD-LIST-01 · AD-CMP-04 "multi-select lists are checkboxes" ·
// AD-A11Y-04 · AD-A11Y-05 · D-UX-02 — existing tokens only): a trigger button with the filter's name and, when
// some are chosen, how many; it opens a popover with the options as a CheckboxGroup. Choosing narrows at once —
// the screen shows the chosen ones as removable chips and owns "Clear all". `min` keeps at least that many chosen
// (the status filter keeps one): the last ticked option cannot be unticked.

export interface MultiSelectProps {
  /** Translated name of the filter — the trigger's text and the group's name. */
  readonly label: string;
  readonly options: readonly ChoiceOption[];
  /** The values chosen now. */
  readonly values: readonly string[];
  /** Told the new chosen values, in the order of `options`. */
  readonly onChange: (values: readonly string[]) => void;
  /** The least number of options that stay chosen; default 0. */
  readonly min?: number;
  readonly 'data-testid'?: string;
}

export function MultiSelect({
  label,
  options,
  values,
  onChange,
  min = 0,
  'data-testid': testId,
}: MultiSelectProps) {
  const choose = (next: readonly string[]) => {
    if (next.length >= min) onChange(next);
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="secondary"
          icon={<ChevronDown aria-hidden />}
          data-testid={testId}
         
        >
          {values.length === 0 ? label : `${label} · ${values.length}`}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={label} className="w-64">
        <CheckboxGroup aria-label={label} options={options} values={values} onChange={choose} />
      </PopoverContent>
    </Popover>
  );
}
