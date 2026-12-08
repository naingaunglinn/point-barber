'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

import { challengeOf, createVerifier, HANDOFF_DEEP_LINK_PREFIX, HttpStatus } from '@point/shared';

import { PUBLIC_API_BASE } from '../../env';
import { ApiProblem, api } from '../api/client';
import { navigation } from '../session/navigate';
import { ME_QUERY_KEY } from '../session/use-me';
import { getShell } from './get-shell';

// Google sign-in through the system browser (ADR-005 decision 4 · P1.AUTH.06 · add-android-shell design
// D7): a 32-byte verifier held in this closure only, the start page opened outside the WebView (or as a
// top-level navigation in the installed iPhone app), then a poll of `POST /v1/auth/handoff` every 2 s for
// up to 5 minutes — at once when the app's deep link arrives and when the page becomes visible again —
// with one request in flight. The ticks are counted, never read from the device's clock (CG-TIME-03).
// Nothing is written to `localStorage` or `sessionStorage`.

export const POLL_EVERY_MS = 2_000;
export const POLL_FOR_MS = 5 * 60 * 1_000;
const TICKS = POLL_FOR_MS / POLL_EVERY_MS;

export type HandoffClient = 'shell' | 'pwa';

/** `idle` → `waiting` (the browser is open) → `idle` on success, or `expired` / `refused`. */
export type HandoffState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'waiting' }
  /** The hand-off ended without a session (401): show `auth.handoff.expired` and enable the button. */
  | { readonly kind: 'expired' }
  /** 429: the address used its hour of failed hand-offs; the code is the problem's (`rate_limited`). */
  | { readonly kind: 'refused'; readonly code: string; readonly retryAfter?: number };

interface Run {
  readonly verifier: string;
  /** The shell's one-time code from the deep link (owner A+B, 08/Dec/2026); without it a poll cannot collect. */
  code: string | undefined;
  inFlight: boolean;
  ticks: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  stopped: boolean;
  stopListening: () => void;
}

/** The one-time `code` of `point://auth/handoff?done=1&code=…`; undefined when absent or malformed. */
function codeOf(url: string): string | undefined {
  const code = new URL(url.replace(/^point:/, 'https:')).searchParams.get('code');
  return code !== null && /^[A-Za-z0-9_-]{43}$/.test(code) ? code : undefined;
}

const isPending = (body: unknown): boolean =>
  typeof body === 'object' && body !== null && 'status' in body && body.status === 'pending';

export function useGoogleHandoff(): {
  readonly state: HandoffState;
  readonly start: (client: HandoffClient) => Promise<void>;
} {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [state, setState] = useState<HandoffState>({ kind: 'idle' });
  const run = useRef<Run | undefined>(undefined);

  const stop = useCallback(() => {
    const current = run.current;
    if (current === undefined) return;
    current.stopped = true;
    if (current.timer !== undefined) clearTimeout(current.timer);
    current.stopListening();
    run.current = undefined;
  }, []);
  useEffect(() => stop, [stop]);

  const finish = useCallback(
    (next: HandoffState) => {
      stop();
      setState(next);
    },
    [stop],
  );

  /** One request; true when the hand-off is over. */
  const poll = useCallback(
    async (current: Run): Promise<void> => {
      if (current.stopped || current.inFlight) return;
      current.inFlight = true;
      try {
        const body = await api<unknown>('/auth/handoff', {
          method: 'POST',
          body: {
            verifier: current.verifier,
            ...(current.code === undefined ? {} : { code: current.code }),
          },
          signIn: true,
        });
        if (current.stopped || isPending(body)) return;
        finish({ kind: 'idle' });
        await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
        router.replace('/');
      } catch (failure) {
        if (current.stopped) return;
        if (failure instanceof ApiProblem && failure.status === HttpStatus.UNAUTHORIZED) {
          finish({ kind: 'expired' });
        } else if (
          failure instanceof ApiProblem &&
          failure.status === HttpStatus.TOO_MANY_REQUESTS
        ) {
          const { code, retry_after: retryAfter } = failure.problem;
          finish({ kind: 'refused', code, ...(retryAfter === undefined ? {} : { retryAfter }) });
        }
        // A lost connection or a 5xx is tried again at the next tick, until the 5 minutes are over.
      } finally {
        current.inFlight = false;
      }
    },
    [finish, queryClient, router],
  );

  const start = useCallback(
    async (client: HandoffClient): Promise<void> => {
      stop();
      const verifier = createVerifier();
      const challenge = await challengeOf(verifier);
      const shell = getShell();
      if (client === 'shell' && shell === null) throw new Error('Google hand-off: no shell bridge');
      const current: Run = {
        verifier,
        code: undefined,
        inFlight: false,
        ticks: 0,
        timer: undefined,
        stopped: false,
        stopListening: () => undefined,
      };
      run.current = current;
      setState({ kind: 'waiting' });

      const tick = () => {
        current.ticks += 1;
        void poll(current).then(() => {
          // The poll of the 5-minute mark is the last one: still waiting after it means no answer came.
          if (!current.stopped && current.ticks >= TICKS) finish({ kind: 'expired' });
        });
        if (current.ticks < TICKS) current.timer = setTimeout(tick, POLL_EVERY_MS);
      };
      current.timer = setTimeout(tick, POLL_EVERY_MS);

      const onVisible = () => {
        if (document.visibilityState === 'visible') void poll(current);
      };
      document.addEventListener('visibilitychange', onVisible);
      const stopDeepLink = shell?.onDeepLink((url) => {
        if (!url.startsWith(HANDOFF_DEEP_LINK_PREFIX)) return;
        const code = codeOf(url);
        if (code !== undefined) current.code = code;
        void poll(current);
      });
      current.stopListening = () => {
        document.removeEventListener('visibilitychange', onVisible);
        stopDeepLink?.();
      };

      const query = new URLSearchParams({ client, challenge });
      const address = new URL(
        `${PUBLIC_API_BASE}/auth/google/start?${query.toString()}`,
        window.location.origin,
      ).href;
      if (client === 'shell') await shell?.openExternal(address);
      else navigation.assign(address);
    },
    [finish, poll, stop],
  );

  return { state, start };
}
