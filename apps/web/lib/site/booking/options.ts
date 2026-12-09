'use client';

import { useQuery } from '@tanstack/react-query';

import {
  LocationType,
  publicBookingOptionsSchema,
  type PublicBookingOptionsDto,
} from '@point/shared';

import type { BookingLocation } from './url-state';
import { publicApi } from './public-api';

// P3.PUB.01 in the modal (design D4 · D12 · FE-PERF-03): the branch's services, barbers, home availability and
// booking rules for one location. Fetched when the branch is known, never cached by the browser (`no-store`) and
// refetched on every opening of a step (`staleTime: 0`); a stale request is aborted by the query's signal.
export const optionsKey = (branch: string, location: BookingLocation) =>
  ['public', 'options', branch, location] as const;

export const locationType = (location: BookingLocation): 1 | 2 =>
  location === 'home' ? LocationType.HOME : LocationType.BRANCH;

export function usePublicOptions(branch: string | null, location: BookingLocation) {
  return useQuery<PublicBookingOptionsDto>({
    queryKey: optionsKey(branch ?? '', location),
    enabled: branch !== null,
    staleTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      publicBookingOptionsSchema.parse(
        await publicApi<unknown>('/public/booking/options', {
          signal,
          query: { branch: branch ?? '', location_type: String(locationType(location)) },
        }),
      ),
  });
}
