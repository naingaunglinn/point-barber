'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { toDate, type Instant, type SystemStatus } from '@point/shared';
import { deviceInstant } from '@point/ui';

import { api } from '../api/client';

// The clock of the public site's "open now" (FE-BR-02 · FE-CMP-07 · owner PS6 ★ · add-public-website-pages
// design D8). A cached page holds no "now" of its own, so the browser asks `GET /api/v1/system/status` — public
// and never cached — once on load, keeps the server's instant running with its own monotonic clock
// (`performance.now()`), and moves it on at every minute of Myanmar Time so a page left open over closing time
// changes without a reload. When that request fails it starts from the device's instant instead; the zone is
// always Asia/Yangon (the callers read the instant through the shared MMT helpers, never the device's zone).
// Before the first answer — the server render and the first client render — there is no instant: `useMmtNow()`
// is null and the status shows nothing, so the cached HTML never carries a stale one.
const MINUTE = 60_000;

export const MmtNowContext = createContext<Date | null>(null);

export function MmtClockProvider({ children }: Readonly<{ children: ReactNode }>) {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = (seed: Instant) => {
      if (stopped) return;
      const base = toDate(seed).getTime();
      const startedAt = performance.now();
      const read = () => base + (performance.now() - startedAt);
      setNow(new Date(read()));
      const tick = () => {
        setNow(new Date(read()));
        timer = setTimeout(tick, MINUTE - (read() % MINUTE));
      };
      timer = setTimeout(tick, MINUTE - (read() % MINUTE));
    };
    api<SystemStatus>('/system/status').then(
      (status) => run(status.server_time),
      () => run(deviceInstant()),
    );
    return () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);

  return <MmtNowContext.Provider value={now}>{children}</MmtNowContext.Provider>;
}

/** The current instant (Myanmar Time is read from it by the shared helpers), or null until it is known. */
export function useMmtNow(): Date | null {
  return useContext(MmtNowContext);
}
