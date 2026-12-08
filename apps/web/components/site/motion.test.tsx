// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderSite } from '../../test/render-site';
import { site } from '../../test/site-fixtures';
import { MOTION } from '../../lib/site/motion';
import { Hero } from './Hero';
import { HeroTimeline } from './HeroTimeline';
import { Reveal } from './Reveal';
import { RevealEffect } from './RevealEffect';

// add-public-website-pages task 8.1 — spec "Motion adds entrances without delaying content and respects reduced
// motion" (FE-VIS-07 · FE-PERF-08 · FE-A11Y-06): the entrances load after hydration, never with reduced motion, move
// only `opacity` and `transform`, and treat a Myanmar title as one element.
const motion = vi.hoisted(() => ({
  animate: vi.fn(() => ({ finished: Promise.resolve() })),
  inView: vi.fn((_element: Element, _onStart: () => void) => vi.fn()),
}));
vi.mock('motion', () => motion);

const gsapCalls = vi.hoisted(() => ({
  from: vi.fn(),
  revert: vi.fn(),
}));
vi.mock('gsap', () => {
  const timeline = { from: gsapCalls.from.mockReturnThis() };
  return {
    default: {
      context: (callback: () => void) => {
        callback();
        return { revert: gsapCalls.revert };
      },
      timeline: () => timeline,
    },
  };
});

const SECTION = 'A section of the page';

function reducedMotion(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: reduce && query.includes('reduce'), media: query })),
  );
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Reveal', () => {
  it('Scenario: Reduced motion — every section is visible at once with no transform applied', async () => {
    reducedMotion(true);
    const { container } = render(
      <Reveal>
        <p>{SECTION}</p>
      </Reveal>,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByText(SECTION)).not.toBeNull();
    expect(container.firstElementChild?.getAttribute('style')).toBeNull();
    expect(motion.inView).not.toHaveBeenCalled();
    expect(motion.animate).not.toHaveBeenCalled();
  });

  it('the page is complete before the animation chunk loads (the section is in the first render)', () => {
    reducedMotion(false);
    const { container } = render(
      <Reveal>
        <p>{SECTION}</p>
      </Reveal>,
    );
    expect(screen.getByText(SECTION)).not.toBeNull();
    expect(container.firstElementChild?.getAttribute('style')).toBeNull();
  });
});

describe('RevealEffect', () => {
  const below = () => {
    const element = document.createElement('div');
    document.body.append(element);
    element.getBoundingClientRect = () => ({ top: 2000 }) as DOMRect;
    return element;
  };

  it('a section below the fold is hidden with opacity only, then animated once with opacity and y', () => {
    const element = below();
    const target = createRef<HTMLElement>();
    target.current = element;
    render(<RevealEffect target={target} />);
    expect(element.style.opacity).toBe('0');
    expect(motion.inView).toHaveBeenCalledTimes(1);
    const start = motion.inView.mock.calls[0]?.[1];
    start?.();
    const [animated, keyframes, options] = motion.animate.mock.calls[0] as unknown as [
      Element,
      Record<string, unknown>,
      { duration: number },
    ];
    expect(animated).toBe(element);
    expect(Object.keys(keyframes).sort()).toEqual(['opacity', 'y']);
    expect(keyframes.y).toEqual([16, 0]);
    expect(options.duration).toBeGreaterThanOrEqual(0.3);
    expect(options.duration).toBeLessThanOrEqual(0.4);
  });

  it('a section already on screen is left alone', () => {
    const element = document.createElement('div');
    element.getBoundingClientRect = () => ({ top: 100 }) as DOMRect;
    const target = createRef<HTMLElement>();
    target.current = element;
    render(<RevealEffect target={target} />);
    expect(element.style.opacity).toBe('');
    expect(motion.inView).not.toHaveBeenCalled();
  });

  it('puts the section back when the page unmounts', () => {
    const element = below();
    const target = createRef<HTMLElement>();
    target.current = element;
    render(<RevealEffect target={target} />).unmount();
    expect(element.style.opacity).toBe('');
  });
});

describe('HeroTimeline', () => {
  const hero = (title: string) => {
    document.body.innerHTML = `<section id="root"><h1 data-hero="title">${title}</h1><p data-hero="subtitle">s</p><div data-hero="actions"><a href="/">Book</a></div></section>`;
    const root = createRef<HTMLElement>();
    root.current = document.getElementById('root');
    return root;
  };

  it('Scenario: Myanmar headings are not split — the title is one animated element', () => {
    const root = hero('ဆံပင်ညှပ်ဆိုင်');
    render(<HeroTimeline root={root} />);
    const title = root.current?.querySelector('h1');
    const first = gsapCalls.from.mock.calls[0] as unknown as [unknown, unknown, number];
    expect(first[0]).toBe(title);
    expect(Array.isArray(first[0])).toBe(false);
    expect(title?.children.length).toBe(0);
    expect(gsapCalls.from.mock.calls.filter((call) => call[0] === title)).toHaveLength(1);
  });

  it('changes only opacity and y, in 600 ms in all, and reverts on unmount', () => {
    const root = hero('Point');
    render(<HeroTimeline root={root} />).unmount();
    const calls = gsapCalls.from.mock.calls as unknown as [
      unknown,
      Record<string, unknown>,
      number,
    ][];
    expect(calls).toHaveLength(3);
    for (const [, vars] of calls) expect(Object.keys(vars).sort()).toEqual(['opacity', 'y']);
    expect(gsapCalls.revert).toHaveBeenCalledTimes(1);
    expect(MOTION.heroTotal).toBeLessThanOrEqual(0.6);
  });
});

describe('Hero with motion', () => {
  it('runs no timeline with reduced motion and marks its three parts for it otherwise', async () => {
    reducedMotion(true);
    const { container, unmount } = renderSite(<Hero locale="my" site={site()} />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(gsapCalls.from).not.toHaveBeenCalled();
    expect(container.querySelector('[data-hero="title"]')).not.toBeNull();
    unmount();
    reducedMotion(false);
    renderSite(<Hero locale="my" site={site()} />);
    await waitFor(() => expect(gsapCalls.from).toHaveBeenCalled());
  });
});
