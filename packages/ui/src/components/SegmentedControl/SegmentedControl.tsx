'use client';

import { cn } from 'cn';

import { DataText } from '../DataText/DataText';

// The segmented control (AD-CMP-03 · AD-A11Y-05 · AD-VIS-07 · D-UX-02 — existing tokens only): 2–4 mutually
// exclusive, frequently switched options in one row (Day / Week / List) — never for more than 4. A named group of
// toggle buttons as the language switch is, the chosen one pressed with the primary tokens; each button is 40 px
// high with an invisible 2 px margin so the touch target is 44 px. The group is named by `aria-label` (a visible
// title usually names it already). Option text goes through DataText.

export interface SegmentedOption<V extends string = string> {
  readonly value: V;
  /** Translated text. */
  readonly label: string;
  /** Set on the button, for the screen's tests. */
  readonly testId?: string;
}

/** AD-CMP-03: at most 4 options. */
export const SEGMENTED_LIMIT = 4;

export interface SegmentedControlProps<V extends string = string> {
  readonly options: readonly SegmentedOption<V>[];
  readonly value: V;
  readonly onChange: (value: V) => void;
  /** Translated name of the group. */
  readonly 'aria-label': string;
  readonly 'data-testid'?: string;
}

export function SegmentedControl<V extends string = string>({
  options,
  value,
  onChange,
  'aria-label': name,
  'data-testid': testId,
}: SegmentedControlProps<V>) {
  return (
    <div
      role="group"
      aria-label={name}
      data-slot="segmented-control"
      data-testid={testId}
      className="inline-flex gap-1 rounded-md border border-border p-0.5"
    >
      {options.slice(0, SEGMENTED_LIMIT).map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          data-testid={option.testId}
          onClick={() => {
            if (option.value !== value) onChange(option.value);
          }}
          className={cn(
            "relative h-10 min-w-11 rounded-sm px-3 text-sm font-semibold after:absolute after:-inset-y-0.5 after:inset-x-0 after:content-['']",
            option.value === value
              ? 'bg-primary text-primary-foreground'
              : 'text-foreground hover:bg-muted',
          )}
        >
          <DataText>{option.label}</DataText>
        </button>
      ))}
    </div>
  );
}
