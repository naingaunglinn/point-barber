'use client';

import { animate, inView } from 'motion';
import { useEffect, type RefObject } from 'react';

import { MOTION } from '../../lib/site/motion';

// The Motion half of `Reveal` (loaded after hydration — design D11). A section already on screen is left alone (no
// delay of content, no layout shift); one below the fold is hidden with `opacity` only and, the first time it is
// seen, animated from 16 px below to its place. Only `opacity` and `transform` are touched, and the inline styles are
// removed again once it has arrived or when the page unmounts.
export function RevealEffect({ target }: Readonly<{ target: RefObject<HTMLElement | null> }>) {
  useEffect(() => {
    const element = target.current;
    if (element === null) return undefined;
    if (element.getBoundingClientRect().top < window.innerHeight) return undefined;
    element.style.opacity = '0';
    const stop = inView(
      element,
      () => {
        void animate(
          element,
          { opacity: [0, 1], y: [MOTION.reveal.offset, 0] },
          { duration: MOTION.reveal.duration, ease: 'easeOut' },
        ).finished.then(() => {
          element.style.removeProperty('opacity');
          element.style.removeProperty('transform');
        });
      },
      { amount: 0.1 },
    );
    return () => {
      stop();
      element.style.removeProperty('opacity');
      element.style.removeProperty('transform');
    };
  }, [target]);
  return null;
}
