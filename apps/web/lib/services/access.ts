'use client';

import { useCan } from '../session/grants';

// add-service-catalogue — who reaches what on Settings › Services & categories (AD-PERM-02 · AD-PERM-03 ·
// API-PERM-07 · design D11): the catalogue masters are company data, so every master write needs its code
// at company scope; the screen never shows a control the API refuses. The API checks every request.

/** The four service codes (permissions.json): any of them, at any scope, opens the screen. */
export const SERVICE_CODES = [
  'service.view',
  'service.create',
  'service.update',
  'service.delete',
] as const;

export interface ServiceAccess {
  /** Any service code (service.view⁺): the menu item and the list. */
  readonly any: boolean;
  /** `service.create` at company scope: New service, Add category. */
  readonly create: boolean;
  /** `service.update` at company scope: rename, switch, reorder the master categories (P2.CAT.03 / 05). */
  readonly update: boolean;
  /** `service.delete` at company scope: archive a category or a service (P2.CAT.04 · P2.SVC.05). */
  readonly archive: boolean;
}

export function useServiceAccess(): ServiceAccess {
  const can = useCan();
  return {
    any: SERVICE_CODES.some((code) => can(code)),
    create: can('service.create', { level: 'company' }),
    update: can('service.update', { level: 'company' }),
    archive: can('service.delete', { level: 'company' }),
  };
}
