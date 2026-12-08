'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { type MeResponse, RT_SAFETY_NET_MS } from '@point/shared';
import { useGuardedRouter } from '@point/ui';

import { setApiHandlers } from '../api/client';
import { reportCaught } from '../observability/browser';
import { navigation } from '../session/navigate';
import { loginUrl } from '../session/return-to';
import { isSigningOut } from '../session/signing-out';
import { ME_QUERY_KEY } from '../session/use-me';
import { createRealtimeClient, type RealtimeClient } from './client';
import { type RealtimeHandler, RealtimeHub, type RealtimeMap } from './hub';

// The page's one socket (ADR-008 · AD-RT-01 · add-realtime-gateway design D10): mounted once in the session
// layer, below `GrantsProvider`, so it exists only for a signed-in page. It owns the client and the hub; the
// screens reach it through `useRealtime(map)` and `useRealtimeSubscribe()`.

export interface RealtimeContextValue {
  register(read: () => RealtimeMap): () => void;
  subscribe(eventName: string, handler: RealtimeHandler): () => void;
}

/** Undefined outside a `RealtimeProvider` — a public page or a test that renders one screen alone. */
export const RealtimeContext = createContext<RealtimeContextValue | undefined>(undefined);

/** The seam of `add-notifications-inbox`: `subscribe(eventName, handler)` returns the unsubscribe. */
export function useRealtimeSubscribe(): RealtimeContextValue['subscribe'] | undefined {
  return useContext(RealtimeContext)?.subscribe;
}

export function RealtimeProvider({
  createClient = createRealtimeClient,
  children,
}: Readonly<{
  /** Tests give a fake client. */
  createClient?: () => RealtimeClient;
  children: ReactNode;
}>) {
  const queryClient = useQueryClient();
  const guard = useGuardedRouter();
  const latest = useRef({ guard });
  latest.current = { guard };
  const [hub] = useState(
    () =>
      new RealtimeHub(
        {
          queryClient,
          createClient,
          report: reportCaught,
          ownSessionId: () => queryClient.getQueryData<MeResponse>(ME_QUERY_KEY)?.session.id,
          // The session layer's 401 path, with the reason of the revoke: no question about unsaved edits,
          // and the calls still in flight must not send the browser there without it (AD-AUTH-01 · UG4).
          onOwnSessionRevoked: (reason) => {
            // The user's own sign-out is on its way to `/login?reason=1` (`signOut()`); this event is its echo.
            if (isSigningOut()) return;
            setApiHandlers({});
            latest.current.guard.bypass(() => {
              navigation.assign(
                loginUrl({
                  reason,
                  returnTo: `${window.location.pathname}${window.location.search}`,
                }),
              );
            });
          },
        },
        RT_SAFETY_NET_MS,
      ),
  );
  useEffect(() => {
    hub.start();
    return () => {
      hub.stop();
    };
  }, [hub]);
  const value = useMemo(() => ({ register: hub.register, subscribe: hub.subscribe }), [hub]);
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}
