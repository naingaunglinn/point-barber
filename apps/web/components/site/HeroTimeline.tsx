'use client';

import gsap from 'gsap';
import { useEffect, type RefObject } from 'react';

import { MOTION } from '../../lib/site/motion';

// The hero's entrance (FE-VIS-07 · design D11), loaded after hydration on the home page only: the title, the subtitle
// and the buttons rise 16 px and fade in, one after the other, 600 ms in all. Each is animated as ONE element — a
// Myanmar title is never split into letters or words (the shaping of the script breaks). Only `opacity` and
// `transform` change; `revert()` puts the page back as the server drew it.
export function HeroTimeline({ root }: Readonly<{ root: RefObject<HTMLElement | null> }>) {
  useEffect(() => {
    const section = root.current;
    if (section === null) return undefined;
    const context = gsap.context(() => {
      const parts = ['title', 'subtitle', 'actions']
        .map((name) => section.querySelector<HTMLElement>(`[data-hero="${name}"]`))
        .filter((part): part is HTMLElement => part !== null);
      const step = MOTION.heroTotal / (parts.length + 2);
      const timeline = gsap.timeline({ defaults: { ease: 'power2.out', duration: step * 3 } });
      parts.forEach((part, index) => {
        timeline.from(part, { opacity: 0, y: MOTION.reveal.offset }, index * step);
      });
    }, section);
    return () => context.revert();
  }, [root]);
  return null;
}
