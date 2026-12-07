'use client';

import { cn } from 'cn';
import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, type FocusEvent, type KeyboardEvent, type Ref } from 'react';

import { Input } from '../../primitives/input';
import { Button } from '../Button/Button';

// A search box with its magnifier button (AD-LIST-01 · AD-NAV-05 · owner review 12/Oct/2026): the
// placeholder says what it searches and names the field; the text is reported as it is typed, and the
// magnifier — or Enter, the keyboard's "search" key on a phone — reports the search and closes the
// phone's keyboard so the results are visible. A `role="search"` landmark, not a form, so it can sit
// inside one.

/** The field as a combobox over a list below it (the global search — AD-NAV-05 · AD-A11Y-04). */
export interface SearchInputCombobox {
  readonly expanded: boolean;
  /** The id of the list the field controls. */
  readonly controls: string;
  /** The id of the highlighted option, if one is. */
  readonly activeDescendant?: string;
  /** Keys the list handles (arrows, Enter on an option, Esc); `preventDefault()` keeps the field's own Enter. */
  readonly onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  readonly onFocus?: (event: FocusEvent<HTMLInputElement>) => void;
  readonly onBlur?: (event: FocusEvent<HTMLInputElement>) => void;
}

export interface SearchInputProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** The magnifier or Enter: search now. */
  readonly onSearch?: (value: string) => void;
  /** Translated: what it searches ("Receipt no."). */
  readonly placeholder: string;
  readonly className?: string;
  /** Makes the field a combobox over a list; Enter and the magnifier then keep the focus in the field. */
  readonly combobox?: SearchInputCombobox;
  /** The text field itself (to focus it from a shortcut). */
  readonly inputRef?: Ref<HTMLInputElement>;
}

export function SearchInput({
  value,
  onChange,
  onSearch,
  placeholder,
  className,
  combobox,
  inputRef,
}: SearchInputProps) {
  const t = useTranslations('common.action');
  const input = useRef<HTMLInputElement | null>(null);
  const search = () => {
    // The phone keyboard closes so the results show — but a combobox keeps the focus for the arrows.
    if (combobox === undefined) input.current?.blur();
    onSearch?.(value);
  };
  return (
    <div
      role="search"
      className={cn('flex items-stretch gap-2', className)}
      data-slot="search-input"
    >
      <Input
        ref={(element) => {
          input.current = element;
          if (typeof inputRef === 'function') inputRef(element);
          else if (inputRef !== undefined && inputRef !== null) inputRef.current = element;
        }}
        type="search"
        enterKeyHint="search"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(event) => onChange(event.target.value)}
        {...(combobox === undefined
          ? {}
          : {
              role: 'combobox',
              'aria-autocomplete': 'list' as const,
              'aria-expanded': combobox.expanded,
              'aria-controls': combobox.expanded ? combobox.controls : undefined,
              'aria-activedescendant': combobox.activeDescendant,
              onFocus: combobox.onFocus,
              onBlur: combobox.onBlur,
            })}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          combobox?.onKeyDown(event);
          if (event.defaultPrevented || event.key !== 'Enter') return;
          event.preventDefault();
          search();
        }}
        className="h-12 min-w-0 flex-1 text-base md:h-10"
      />
      <Button
        variant="secondary"
        iconOnly
        icon={<Search />}
        aria-label={t('search')}
        onClick={search}
      />
    </div>
  );
}
