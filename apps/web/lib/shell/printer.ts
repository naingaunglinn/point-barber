'use client';

import { useSyncExternalStore } from 'react';

import type { BondedPrinter } from '@point/shared';

// The receipt printer chosen on this phone (add-android-shell design D10 · owner AS5): kept in the device's
// own storage under `point.printer` — never on the server, since a phone and its printer belong together.
// A value that does not read as a printer is treated as "none chosen".

export const PRINTER_KEY = 'point.printer';
const CHANGED = 'point:printer-changed';

const isPrinter = (value: unknown): value is BondedPrinter =>
  typeof value === 'object' &&
  value !== null &&
  'name' in value &&
  typeof value.name === 'string' &&
  'address' in value &&
  typeof value.address === 'string' &&
  value.address !== '';

/** The text of the chosen printer as stored; a string compares by value, so it is a stable snapshot. */
function snapshot(): string | null {
  try {
    return globalThis.localStorage.getItem(PRINTER_KEY);
  } catch {
    return null;
  }
}

function parse(text: string | null): BondedPrinter | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return isPrinter(value) ? { name: value.name, address: value.address } : null;
  } catch {
    return null;
  }
}

/** The printer chosen on this phone, or null. */
export const readPrinter = (): BondedPrinter | null => parse(snapshot());

/** Keeps the choice; every `usePrinter` on the page follows. */
export function choosePrinter(printer: BondedPrinter): void {
  globalThis.localStorage.setItem(PRINTER_KEY, JSON.stringify(printer));
  globalThis.dispatchEvent(new Event(CHANGED));
}

function subscribe(onChange: () => void): () => void {
  globalThis.addEventListener(CHANGED, onChange);
  globalThis.addEventListener('storage', onChange);
  return () => {
    globalThis.removeEventListener(CHANGED, onChange);
    globalThis.removeEventListener('storage', onChange);
  };
}

/** The chosen printer, kept current. */
export function usePrinter(): BondedPrinter | null {
  return parse(useSyncExternalStore(subscribe, snapshot, () => null));
}
