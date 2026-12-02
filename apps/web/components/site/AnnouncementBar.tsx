'use client';

import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import type { Locale } from '@point/i18n';
import { localized } from '@point/shared';
import { Button } from '@point/ui';

// The announcement bar (FE-GLB-02 · FE-CMP-08 · P8-RULE-13): above the header, one line in the info style that
// expands on a tap, and a close button that hides it for the browser session — `sessionStorage` under its dates
// and text, read inside try / catch (a private window or blocked storage still shows it). Text only: no image,
// no blinking. The API sends it only between its dates; this component never decides that.
export interface AnnouncementBarProps {
  readonly locale: Locale;
  readonly announcement: {
    readonly text_mm: string;
    readonly text_en: string | null;
    readonly start_date: string;
    readonly end_date: string;
  };
}

const storageKey = ({
  start_date,
  end_date,
  text_mm,
  text_en,
}: AnnouncementBarProps['announcement']) =>
  `point.site.announcement:${start_date}:${end_date}:${text_mm}:${text_en ?? ''}`;

function wasClosed(key: string): boolean {
  try {
    return window.sessionStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

function remember(key: string): void {
  try {
    window.sessionStorage.setItem(key, '1');
  } catch {
    // Storage is blocked: the bar stays closed until the page changes, which is all it can promise.
  }
}

export function AnnouncementBar({ locale, announcement }: Readonly<AnnouncementBarProps>) {
  const t = useTranslations('site.layout');
  const common = useTranslations('common.action');
  const key = storageKey(announcement);
  const [closed, setClosed] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (wasClosed(key)) setClosed(true);
  }, [key]);

  if (closed) return null;
  return (
    <section
      aria-label={t('announcement_label')}
      data-slot="announcement-bar"
      className="bg-info text-info-foreground"
    >
      <div className="mx-auto flex w-full max-w-[70rem] items-center gap-2 px-4">
        <Button
          variant="ghost"
          fullWidth
          aria-expanded={expanded}
          className="justify-start text-start text-info-foreground hover:bg-transparent"
          onClick={() => setExpanded((open) => !open)}
        >
          <span className={expanded ? 'whitespace-normal' : 'truncate'}>
            {localized(announcement, 'text', locale)}
          </span>
        </Button>
        <Button
          variant="ghost"
          iconOnly
          icon={<X aria-hidden />}
          aria-label={common('close')}
          className="text-info-foreground hover:bg-transparent"
          onClick={() => {
            remember(key);
            setClosed(true);
          }}
        />
      </div>
    </section>
  );
}
