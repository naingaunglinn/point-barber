'use client';

import { Star, StarHalf } from 'lucide-react';
import { useTranslations } from 'next-intl';

const STARS = [1, 2, 3, 4, 5] as const;

// The shop's rating of a barber (FE-HOME-05 · FE-CMP-02a · FE-COPY-03 · OPEN-37): five stars (half stars are half
// filled), the number and the caption "Point rating" — required, so no visitor reads it as customer reviews. The
// stars are decoration; the row's accessible name carries the number ("Point rating 4.5 of 5"). A barber without
// a rating has no row at all — the caller omits the component.
export function RatingRow({ rating }: Readonly<{ rating: number }>) {
  const t = useTranslations('site.barber');
  const value = rating.toFixed(1);
  return (
    <div
      role="img"
      aria-label={t('rating_label', { rating: value })}
      data-slot="rating-row"
      className="flex flex-wrap items-center gap-x-2 text-base"
    >
      <span aria-hidden className="flex">
        {STARS.map((position) => (
          <span key={position} className="relative size-5">
            <Star className="absolute inset-0 size-5" />
            {rating >= position ? (
              <Star className="absolute inset-0 size-5 fill-current" />
            ) : rating >= position - 0.5 ? (
              <StarHalf className="absolute inset-0 size-5 fill-current" />
            ) : null}
          </span>
        ))}
      </span>
      <span aria-hidden className="font-numeric font-semibold">
        {value}
      </span>
      <span aria-hidden className="text-muted-foreground">
        {t('rating_caption')}
      </span>
    </div>
  );
}
