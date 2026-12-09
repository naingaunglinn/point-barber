import { DayPortion, LeaveStatus, type Locale, formatDate, formatTime } from '@point/shared';

// The text of one notification, in the viewer's language, from its key (add-notifications-inbox spec
// "Notification text is rendered in the viewer's language from the key" · design D12 · D-PLT-03 ·
// AD-L10N-01 / 02 · AD-FMT-02 / 03 / 10): `t(template_key, params)`. The row stores a template key and the
// payload, never text. A payload member that is an ISO timestamp `x` — the member `at`, or a name ending in
// `_at`, such as `starts_at` — gives the two parameters `{x_date}` and `{x_time}` (Asia/Yangon, the viewer's
// language, digits 0 – 9); every other member is passed as it is, so a customer name or a device label shows
// as stored. A key the client has no text for reads `notification.unknown`, never the key.

/** The part of next-intl's translator this function needs (the root namespace). */
export interface Translator {
  (key: string, values?: Record<string, string | number>): string;
  has(key: string): boolean;
}

export interface NotificationText {
  readonly template_key: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

/** An ISO 8601 instant with an offset (API-DATA-03). */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

const UNKNOWN_KEY = 'notification.unknown';
const UNKNOWN_DEVICE_KEY = 'common.notifications.unknownDevice';

const isTimestampMember = (name: string): boolean => name === 'at' || name.endsWith('_at');

function paramsOf(
  payload: Readonly<Record<string, unknown>>,
  t: Translator,
  locale: Locale,
): Record<string, string | number> {
  const params: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(payload)) {
    if (typeof value === 'string' && isTimestampMember(name) && INSTANT.test(value)) {
      params[`${name}_date`] = formatDate(value, { locale });
      params[`${name}_time`] = formatTime(value, { locale });
      params[name] = value;
    } else if (typeof value === 'string' || typeof value === 'number') {
      params[name] = value;
    } else if (name === 'device_label' && value === null) {
      // `login.new_device` row of a session with no readable device (spec "A sign-in with no device label").
      params[name] = t(UNKNOWN_DEVICE_KEY);
    }
  }
  return params;
}

const LEAVE_PREFIX = 'notification.leave.';
/** The company's half-day cut-off until `/me` says otherwise (`leave.half_day_cutoff_time`, D-LV-05). */
export const DEFAULT_HALF_DAY_CUTOFF = '13:00';
/** Between two dates of a range (AD-FMT-02). */
const RANGE = ' – ';

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

/**
 * The parameters of the three `notification.leave.*` sentences (add-leave-requests design D9 payload + the
 * `employee_name` of lead decision L1 · D12 texts): `{employee}` is `employee_name` (empty for a row stored
 * before it existed), `{dates}` is the date or the range as the screens write it, a half day followed by its
 * portion label in parentheses, and `{status}` is the word of an approve or a reject.
 */
function leaveParamsOf(
  payload: Readonly<Record<string, unknown>>,
  t: Translator,
  locale: Locale,
  cutoff: string,
): Record<string, string> {
  const start = textOf(payload['start_date']);
  const end = textOf(payload['end_date']) ?? start;
  let dates = '';
  if (start !== undefined && end !== undefined) {
    dates =
      start === end
        ? formatDate(start, { locale })
        : [start, end].map((day) => formatDate(day, { locale })).join(RANGE);
    const time = formatTime(cutoff, { locale });
    if (payload['day_portion'] === DayPortion.MORNING) {
      dates += ` (${t('leave.portion.morningUntil', { time })})`;
    } else if (payload['day_portion'] === DayPortion.AFTERNOON) {
      dates += ` (${t('leave.portion.afternoonFrom', { time })})`;
    }
  }
  const status =
    payload['status'] === LeaveStatus.APPROVED
      ? t(`${LEAVE_PREFIX}status.approved`)
      : payload['status'] === LeaveStatus.REJECTED
        ? t(`${LEAVE_PREFIX}status.rejected`)
        : '';
  return { employee: textOf(payload['employee_name']) ?? '', dates, status };
}

export function renderNotification(
  row: NotificationText,
  t: Translator,
  {
    locale,
    halfDayCutoff = DEFAULT_HALF_DAY_CUTOFF,
  }: { readonly locale: Locale; readonly halfDayCutoff?: string },
): string {
  if (!t.has(row.template_key)) return t(UNKNOWN_KEY);
  const params = paramsOf(row.payload, t, locale);
  if (row.template_key.startsWith(LEAVE_PREFIX)) {
    Object.assign(params, leaveParamsOf(row.payload, t, locale, halfDayCutoff));
  }
  return t(row.template_key, params);
}
