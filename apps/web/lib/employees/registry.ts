'use client';

import type { ComponentType } from 'react';

import type { EmployeeDto } from '@point/shared';

import type { EmployeeCan } from './access';

// The tabs of the employee page (add-employee-management spec "The employee page has the tabs the caller may
// use" · AD-EMP-02 · design D12 / "Shared pieces"): `registerEmployeeTab({ key, labelKey, order, visible,
// content })` and `useEmployeeTabs(ctx)`, named as `registerInboxTab` of add-notifications-inbox. A change that
// owns a tab (Roles, Services, Schedule, Attendance, Pay, Documents, Activity) calls `registerEmployeeTab` once
// from its own module's client code and adds one `import` line to `employee-tabs.ts` (the barrel the page
// imports); the page itself never changes. A duplicate `key` throws. `order` is a number, fractions allowed,
// and follows AD-EMP-02: Profile 1 · Branches 2 · Roles 3 · Services 4 · Schedule 5 · Attendance 5.5 · Pay 6 ·
// Documents 7 · Access 8 · Activity 9.

/** What `visible` is asked about: the caller's grants and the employee the page shows. */
export interface EmployeeTabContext {
  readonly can: EmployeeCan;
  readonly employee: {
    readonly id: string;
    readonly user_id: string;
    /** The branches of the employee's active assignments today. */
    readonly branch_ids: readonly string[];
  };
}

/** What a tab's `content` is given. */
export interface EmployeeTabProps {
  readonly employee: EmployeeDto;
}

export interface EmployeeTab {
  /** The tab in the address (`?tab=<key>`), also its test id `employee-tab-<key>`. Unique. */
  readonly key: string;
  /** The language key of the tab's label (`employee.tab.profile`). */
  readonly labelKey: string;
  readonly order: number;
  readonly visible: (context: EmployeeTabContext) => boolean;
  readonly content: ComponentType<EmployeeTabProps>;
}

export interface EmployeeTabRegistry {
  readonly register: (tab: EmployeeTab) => void;
  /** The visible tabs of the context, by `order` (ties keep the order of registration). */
  readonly tabs: (context: EmployeeTabContext) => readonly EmployeeTab[];
}

/** A registry of its own: the page uses one for the app, and tests make theirs so they stay apart. */
export function createEmployeeTabRegistry(): EmployeeTabRegistry {
  const registered: EmployeeTab[] = [];
  return {
    register: (tab) => {
      if (registered.some((other) => other.key === tab.key)) {
        throw new Error(`The employee tab "${tab.key}" is registered twice`);
      }
      registered.push(tab);
    },
    tabs: (context) =>
      registered
        .filter((tab) => tab.visible(context))
        .map((tab, index) => ({ tab, index }))
        .sort((a, b) => a.tab.order - b.tab.order || a.index - b.index)
        .map(({ tab }) => tab),
  };
}

const registry = createEmployeeTabRegistry();

export const registerEmployeeTab = registry.register;

/** The tabs the caller may use on this employee's page, sorted by `order`. */
export function useEmployeeTabs(
  context: EmployeeTabContext,
  source: EmployeeTabRegistry = registry,
): readonly EmployeeTab[] {
  return source.tabs(context);
}
