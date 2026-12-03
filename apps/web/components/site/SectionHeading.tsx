import type { ReactNode } from 'react';

// A section title of the home page: a large display heading with one short line under it in the decoration
// colour (FE-VIS-01b — lines, icons and large headings only, on `--background` or `--card`). The colour comes from
// the token, never a value.
export function SectionHeading({ id, children }: Readonly<{ id: string; children: ReactNode }>) {
  return (
    <div className="flex flex-col gap-2">
      <h2 id={id} className="font-display text-2xl font-bold md:text-3xl">
        {children}
      </h2>
      <span
        aria-hidden
        className="block h-1 w-12"
        style={{ backgroundColor: 'var(--decoration)' }}
      />
    </div>
  );
}
