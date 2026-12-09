import { createTranslator } from 'next-intl';

import { loadMessages, type Locale } from '@point/i18n';
import { formatDateTime, type SystemStatus } from '@point/shared';

// The read-only status page (FE-SYS-03 · D-PLT-08 · owner PS7 ★): whether maintenance is on, the expected end, the
// admin's message in the page language (the other language as fallback), the version and the server time. A plain
// server component: no script, no clock — every value is the one `GET /api/v1/system/status` just answered.
export function StatusView({ locale, status }: Readonly<{ locale: Locale; status: SystemStatus }>) {
  const t = createTranslator({
    locale,
    messages: { site: loadMessages(locale).site },
    namespace: 'site.system',
  });
  const message =
    locale === 'en'
      ? (status.message_en ?? status.message_mm)
      : (status.message_mm ?? status.message_en);
  return (
    <div
      data-testid="site-status"
      className="mx-auto flex w-full max-w-[70rem] flex-col gap-3 px-4 py-12"
    >
      <title>{t('status_title')}</title>
      <h1 className="font-display text-3xl font-bold">{t('status_title')}</h1>
      <p className="text-xl font-semibold" data-slot="maintenance-state">
        {status.maintenance ? t('maintenance_on') : t('maintenance_off')}
      </p>
      {status.maintenance && status.until !== null ? (
        <p className="font-numeric text-base">
          {t('until', { datetime: formatDateTime(status.until, { locale }) })}
        </p>
      ) : null}
      {status.maintenance && message !== null ? (
        <p className="text-base break-words">{message}</p>
      ) : null}
      <p className="font-numeric text-base text-muted-foreground">
        {t('version', { version: status.version })}
      </p>
      <p className="font-numeric text-base text-muted-foreground">
        {t('server_time', { datetime: formatDateTime(status.server_time, { locale }) })}
      </p>
    </div>
  );
}
