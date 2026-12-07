'use client';

import { useEffect, useState } from 'react';

import type { ServiceDto } from '@point/shared';

/**
 * A tab's form edits the service as it was opened — the page follows the live service, the form keeps the
 * user's input and sends the `updated_at` it loaded, so an edit made meanwhile by someone else answers 409
 * `conflict` (AD-RT-02). A save or Reload starts the form again from the service the API answered; so does
 * a newer service (a refetch on window focus) while the form holds no edit. `signature` names the part of
 * the service the tab shows: a different signature is a newer service.
 */
export function useStoredService(service: ServiceDto, signature: (service: ServiceDto) => string) {
  const [base, setBase] = useState(service);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const restart = (next: ServiceDto) => {
    setBase(next);
    setVersion((value) => value + 1);
    setDirty(false);
  };
  useEffect(() => {
    if (!dirty && signature(service) !== signature(base)) restart(service);
  });
  return { base, version, setDirty, restart };
}
