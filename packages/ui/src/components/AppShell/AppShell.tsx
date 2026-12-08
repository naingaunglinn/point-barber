'use client';

import { cn } from 'cn';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import Link from 'next/link';
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../../primitives/tooltip';
import { Button } from '../Button/Button';
import { NavIcon, type NavLinkItem } from '../BottomNav/BottomNav';

// The frame of every staff screen (AD-LAY-01 · AD-LAY-02 · AD-LAY-03 · AD-VIS-10 · AD-VIS-11 · AD-VIS-07 ·
// design D10), switched by CSS at Tailwind's `md` (768 px) and `lg` (1024 px), so the server renders the
// right layout for every width:
// - below 768 px: a top app bar (title, branch chip, search icon, bell — AD-LAY-03, AD-NAV-05) and the
//   bottom navigation; 16 px gutter;
// - 768–1023 px: the icon rail (64 px; icon-only, the label is the accessible name and a tooltip —
//   AD-VIS-11 v1.8); the screens of the active module become tabs at the top of the content (AD-LAY-02);
// - from 1024 px: the rail, the collapsible sub-navigation panel (240 px) and the top bar in the order
//   branch switcher · breadcrumb (the title when there is none) · search · bell · language · user menu;
//   24 px content padding. The page's title itself is its PageHeader `h1`.
// Each slot is rendered once. The rail and the sub-navigation are full-height columns whose content
// sticks to the top; the top bar and the bottom navigation are sticky, not fixed.
// The top bar wraps, so its height depends on its content: the shell measures it (on mount and on every
// resize) and sets it on its root as `--shell-top` in px. A sticky element inside the content sticks
// under the top bar with `top-[var(--shell-top,0px)]` (the OfflineBanner does); outside a shell the
// fallback keeps it at the top.

export interface ShellScreen {
  readonly key: string;
  /** Translated. */
  readonly label: string;
  readonly href: string;
}

export interface ShellModule extends NavLinkItem {
  /** The screens of the module, for the sub-navigation. */
  readonly items?: readonly ShellScreen[];
}

export interface AppShellProps {
  /** The modules the user can see (AD-NAV-02), Home first and Settings last. */
  readonly nav: readonly ShellModule[];
  readonly activeKey?: string;
  readonly activeItemKey?: string;
  readonly children: ReactNode;
  /** A `<BottomNav>` (below 768 px). */
  readonly bottomNav?: ReactNode;
  readonly branchSwitcher?: ReactNode;
  /** The page title in the phone app bar (plain text — the page's `h1` is its PageHeader); from 768 px
   * only when there is no breadcrumb. */
  readonly title?: ReactNode;
  readonly breadcrumb?: ReactNode;
  /** The search field from 768 px (AD-NAV-05). */
  readonly search?: ReactNode;
  /** Below 768 px: the search icon that opens the full-screen search (AD-NAV-05). */
  readonly mobileSearch?: ReactNode;
  readonly bell?: ReactNode;
  readonly language?: ReactNode;
  readonly userMenu?: ReactNode;
  /**
   * `viewport` (default): the shell is at least the screen's height. `parent`: it fills the box it sits
   * in — a framed preview such as the catalogue — and its bars stick inside that box.
   */
  readonly height?: 'viewport' | 'parent';
}

/** The top bar's height in px, set on the shell's root (see the comment above). */
const SHELL_TOP = '--shell-top';
const RAIL_ITEM = 'flex size-12 items-center justify-center rounded-md [&_svg]:size-5';
const SCREEN_LINK = 'flex min-h-11 items-center rounded-md px-3 text-sm break-words';

function activeClass(active: boolean) {
  return active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted';
}

export function AppShell(props: AppShellProps) {
  const { nav, activeKey, activeItemKey, children, bottomNav, branchSwitcher } = props;
  const { title, breadcrumb, search, mobileSearch, bell, language, userMenu } = props;
  const { height = 'viewport' } = props;
  const [collapsed, setCollapsed] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const topBarRef = useRef<HTMLElement>(null);
  const headingId = useId();
  const listId = useId();
  const module = nav.find((item) => item.key === activeKey);
  const screens = module?.items ?? [];

  // Before the first paint, so a sticky element never starts under the top bar.
  useLayoutEffect(() => {
    const shell = shellRef.current;
    const topBar = topBarRef.current;
    if (shell === null || topBar === null) return;
    const update = () => {
      shell.style.setProperty(SHELL_TOP, `${topBar.getBoundingClientRect().height}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(topBar);
    return () => observer.disconnect();
  }, []);

  const screenLinks = (className: string) =>
    screens.map((screen) => {
      const active = screen.key === activeItemKey;
      return (
        <li key={screen.key}>
          <Link
            href={screen.href}
            aria-current={active ? 'page' : undefined}
            className={cn(SCREEN_LINK, className, activeClass(active))}
          >
            {screen.label}
          </Link>
        </li>
      );
    });

  return (
    <TooltipProvider>
      <div
        ref={shellRef}
        data-slot="app-shell"
        className={cn(
          'flex bg-background text-foreground',
          height === 'viewport' ? 'min-h-dvh' : 'min-h-full',
        )}
      >
        <nav
          data-slot="rail"
          className="hidden w-16 shrink-0 flex-col border-e border-border md:flex"
        >
          {/* The column (and its divider) runs the full height; the icons stay in view. */}
          <ul className="sticky top-0 flex flex-col items-center gap-2 py-2">
            {nav.map((item) => {
              const active = item.key === activeKey;
              return (
                <li key={item.key}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Link
                        href={item.href}
                        aria-current={active ? 'page' : undefined}
                        data-testid={item.testId}
                        className={cn(RAIL_ITEM, activeClass(active))}
                      >
                        <NavIcon icon={item.icon} label={item.label} badge={item.badge} />
                      </Link>
                    </TooltipTrigger>
                    <TooltipContent side="right">{item.label}</TooltipContent>
                  </Tooltip>
                </li>
              );
            })}
          </ul>
        </nav>
        {module === undefined || screens.length === 0 ? null : (
          <nav
            data-slot="sub-nav"
            aria-labelledby={headingId}
            data-collapsed={collapsed || undefined}
            className={cn(
              'hidden shrink-0 flex-col border-e border-border lg:flex',
              collapsed ? 'w-14' : 'w-60',
            )}
          >
            <div className="sticky top-0 flex flex-col gap-1 p-2">
              <div className="flex items-center justify-between gap-2">
                <h2
                  id={headingId}
                  className={cn('px-2 font-semibold break-words', collapsed && 'sr-only')}
                >
                  {module.label}
                </h2>
                <Button
                  variant="ghost"
                  iconOnly
                  icon={collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
                  aria-labelledby={headingId}
                  aria-expanded={!collapsed}
                  aria-controls={listId}
                  onClick={() => setCollapsed((value) => !value)}
                />
              </div>
              <ul id={listId} hidden={collapsed} className="flex flex-col gap-1">
                {screenLinks('')}
              </ul>
            </div>
          </nav>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <header
            ref={topBarRef}
            data-slot="top-bar"
            className="sticky top-0 z-20 flex min-h-14 flex-wrap items-center gap-2 border-b border-border bg-background px-4 py-2 md:px-6"
          >
            {branchSwitcher === undefined ? null : (
              <div data-slot="top-branch" className="order-2 md:order-none">
                {branchSwitcher}
              </div>
            )}
            <div data-slot="top-title" className="order-1 min-w-0 flex-1 md:order-none">
              {breadcrumb === undefined ? null : (
                <div className="hidden text-sm text-muted-foreground md:block">{breadcrumb}</div>
              )}
              {title === undefined ? null : (
                // From 768 px the breadcrumb names the page and the PageHeader shows the title.
                <p
                  className={cn(
                    'font-semibold break-words',
                    breadcrumb !== undefined && 'md:hidden',
                  )}
                >
                  {title}
                </p>
              )}
            </div>
            {search === undefined ? null : (
              <div data-slot="top-search" className="hidden md:block">
                {search}
              </div>
            )}
            {mobileSearch === undefined ? null : (
              <div data-slot="top-search-mobile" className="order-3 md:hidden">
                {mobileSearch}
              </div>
            )}
            {bell === undefined ? null : (
              <div data-slot="top-bell" className="order-4 md:order-none">
                {bell}
              </div>
            )}
            {language === undefined ? null : (
              <div data-slot="top-language" className="hidden md:block">
                {language}
              </div>
            )}
            {userMenu === undefined ? null : (
              <div data-slot="top-user" className="hidden md:block">
                {userMenu}
              </div>
            )}
          </header>
          {screens.length === 0 ? null : (
            <nav
              data-slot="sub-tabs"
              aria-label={module?.label}
              className="hidden overflow-x-auto border-b border-border px-6 py-1 md:block lg:hidden"
            >
              <ul className="flex gap-1">{screenLinks('whitespace-nowrap')}</ul>
            </nav>
          )}
          <main data-slot="content" className="min-w-0 flex-1 px-4 py-4 md:p-6">
            {children}
          </main>
          {bottomNav === undefined ? null : (
            <div data-slot="bottom-nav-area" className="sticky bottom-0 z-30 md:hidden">
              {bottomNav}
            </div>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}
