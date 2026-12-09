'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { OptionsSetBody, OptionsViewDto } from '@point/shared';

import { api } from '../api/client';
import { serviceDetailKeys } from './service-queries';

// P2.OPT.02 (add-option-services design D9): the groups and values of a service replaced in one request. The
// answer is the options as stored plus `warnings[]`; the service of the page is read again by the caller, and
// the lists (a service switched to Options changes its row) are invalidated. Not optimistic.

export interface OptionsWarning {
  readonly code: string;
  readonly params: { readonly count: number };
}

export type OptionsSaved = OptionsViewDto & { readonly warnings: readonly OptionsWarning[] };

export function useSetServiceOptions(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: OptionsSetBody) =>
      api<OptionsSaved>(`/services/${id}/options`, { method: 'PUT', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: serviceDetailKeys.lists }),
  });
}
