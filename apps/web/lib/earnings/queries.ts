'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import type { MyEarnings } from '@point/shared';

import { ApiProblem, api } from '../api/client';
import { ME_QUERY_KEY } from '../session/use-me';
import { useCan } from '../session/grants';
import { earningsKeys } from './earnings.keys';

// `GET /v1/me/earnings` (P5.CMS.02 · add-commission-estimate design D8 · AD-PERM-05): enabled only while the caller's
// effective flag is ON (`can('earnings.view_own')`), so with the flag OFF no request is made. Never fresh: loaded again on
// mount and on focus, and invalidated by a finished sale and by `session.updated`. A 403 `earnings_hidden` (the flag was
// switched off elsewhere) loads `/me` again and gives no data, so the tile and the menu item go away.
export function useMyEarnings(month?: string) {
  const can = useCan();
  const client = useQueryClient();
  return useQuery({
    queryKey: earningsKeys.month(month),
    enabled: can('earnings.view_own'),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    retry: false,
    queryFn: async (): Promise<MyEarnings | null> => {
      try {
        return await api<MyEarnings>(
          month === undefined ? '/me/earnings' : `/me/earnings?month=${month}`,
        );
      } catch (error) {
        if (error instanceof ApiProblem && error.problem.code === 'earnings_hidden') {
          await client.invalidateQueries({ queryKey: ME_QUERY_KEY, exact: true });
          return null;
        }
        throw error;
      }
    },
  });
}
