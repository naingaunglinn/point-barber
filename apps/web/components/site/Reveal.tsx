'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { prefersReducedMotion } from '../../lib/site/motion';

// The entrance of a section (FE-VIS-07 · design D11): the page is complete without this — the section is in the
// server HTML, visible and in place. After hydration, and only when the visitor does not ask for reduced motion, the
// Motion chunk loads (`next/dynamic`, never in the first-load JavaScript) and a section that starts below the fold
// fades and rises once as it scrolls into view.
const RevealEffect = dynamic(() => import('./RevealEffect').then((module) => module.RevealEffect), {
  ssr: false,
});

export function Reveal({ children }: Readonly<{ children: ReactNode }>) {
  const target = useRef<HTMLDivElement>(null);
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    setAnimate(!prefersReducedMotion());
  }, []);
  return (
    <div ref={target}>
      {children}
      {animate ? <RevealEffect target={target} /> : null}
    </div>
  );
}
