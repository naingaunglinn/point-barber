'use client';

import { Button } from '@point/ui';

// The employee chips above the phone's one column (AD-CAL-07 · AD-A11Y-05): a row that scrolls sideways, the
// chosen chip pressed; a tap switches the column.

export function EmployeeChips({
  chips,
  selected,
  onSelect,
}: Readonly<{
  chips: readonly { readonly id: string; readonly name: string }[];
  selected: string | null;
  onSelect: (id: string) => void;
}>) {
  return (
    <div
      role="group"
      data-testid="employee-chips"
      className="flex gap-2 overflow-x-auto pb-1"
    >
      {chips.map((chip) => (
        <Button
          key={chip.id}
          variant={chip.id === selected ? 'primary' : 'secondary'}
          aria-pressed={chip.id === selected}
          data-testid="employee-chip"
          className="shrink-0"
          onClick={() => onSelect(chip.id)}
        >
          {chip.name}
        </Button>
      ))}
    </div>
  );
}
