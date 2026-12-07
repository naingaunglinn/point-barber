'use client';

import { useId, type ReactNode } from 'react';

// A titled section of the employee form (AD-FORM-05 — chunking).
export function EmployeeSection({
  title,
  children,
}: Readonly<{ title: string; children: ReactNode }>) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-4">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}
