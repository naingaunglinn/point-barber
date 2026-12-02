'use client';

import { useContext, useEffect, useRef } from 'react';

import { RealtimeContext } from './provider';
import type { RealtimeMap } from './hub';

export type {
  ConnectInfo,
  RealtimeConnectEntry,
  RealtimeEventEntry,
  RealtimeMap,
} from './hub';

/**
 * Registers a map while the component is mounted and removes it on unmount (API-RT-02 · AD-RT-01). The
 * newest `map` of each render is the one that runs; the event names are read when the map is registered,
 * so a map whose names change is registered again. Outside a `RealtimeProvider` it does nothing.
 */
export function useRealtime(map: RealtimeMap): void {
  const realtime = useContext(RealtimeContext);
  const latest = useRef(map);
  latest.current = map;
  const names = Object.keys(map.events ?? {})
    .sort()
    .join('\n');
  useEffect(() => realtime?.register(() => latest.current), [realtime, names]);
}
