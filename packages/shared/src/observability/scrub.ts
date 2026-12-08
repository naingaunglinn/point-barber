// What may reach Sentry from the API and from the web app (add-staging-deploy design D9 / D10 ·
// CG-OBS-03 · CG-SEC-06): no cookie, header, body, query string, user or IP; e-mail addresses and runs
// of 8 or more digits (codes, phone numbers, tokens) in a message or an exception value become
// `[redacted]`; any `extra` / `contexts` key on the redaction list is dropped. The list lives once
// (CG-OBS-03): the API's logger redacts the same keys. Pure functions, unit-tested with built events.

/**
 * Keys whose values never reach a log line or an error report, wherever they appear (CG-OBS-03 ·
 * CG-SEC-06 · add-foundation-auth-access D7 / D8): the mail job's template parameters, tokens,
 * cookies and the internal key; the amounts and the reason of a receivable (add-receivables); a salary and the allocation shares
 * (add-salaries-pay-tab).
 */
export const REDACTED_KEYS = [
  'params',
  'token',
  'cookie',
  'set-cookie',
  'authorization',
  'x-internal-key',
  // add-receivables task 1.6 · P5-RULE-19 · CG-OBS-03: an advance or loan is pay data — its amounts and
  // its reason never reach a log line or an error report.
  'principal_amount',
  'installment_amount',
  'amount',
  'reason',
  'balance_amount',
  // add-salaries-pay-tab task 1.9 · P5-RULE-19 · CG-OBS-03: a salary, its shares and the reason of a
  // withdrawn row are pay data (`reason` is above).
  'basic_salary_amount',
  'percent',
  'shares',
  'archive_reason',
  'salary',
  // add-attendance-clock · P5-RULE-17 · CG-OBS-03 · owner AC-S1 = A: the scanned branch QR token and
  // the phone's position — taken only at clock-in and clock-out, never logged, traced or reported.
  'qr_token',
  'latitude',
  'longitude',
  'clock_in_latitude',
  'clock_in_longitude',
  'clock_out_latitude',
  'clock_out_longitude',
  // The members of a presigned bucket link (CG-SEC-10 · add-attachments-upload design D9).
  'x-amz-signature',
  'x-amz-credential',
  'x-amz-security-token',
  // add-staff-booking task 1.6 · D-BKG-11 · P3-RULE-10: the client-made manage token of a booking, and the
  // captcha token the website booking (add-public-booking-modal) sends.
  'manage_token',
  'captcha_token',
] as const;

export const REDACTED = '[redacted]';

// It ends before a backslash too, so it can run on a JSON line without eating an escaped quote.
const SIGNED_URL_MEMBER = /X-Amz-(?:Signature|Credential|Security-Token)=[^&#\s"'<>\\]*/gi;

/**
 * A presigned link's signature, credential and token replaced, wherever a URL stands in a text (a log
 * field, an error message): the link is a secret for as long as it lives (CG-SEC-10 · ADR-014).
 */
export const redactSignedUrls = (text: string): string =>
  text.replace(
    SIGNED_URL_MEMBER,
    (member) => `${member.slice(0, member.indexOf('=') + 1)}${REDACTED}`,
  );

const EMAIL = /[^\s@<>()"',;]+@[^\s@<>()"',;]+\.[A-Za-z]{2,}/g;
const LONG_DIGITS = /\d{8,}/g;
// A Myanmar mobile number as people write it: 09 or +95 9, then 6 to 9 digits with spaces or dashes.
const MM_PHONE = /(?:\+95[\s-]?|\b0)9(?:[\s-]?\d){6,9}\b/g;

// The `t` of the poster address `/clock?t=<token>` (P5-RULE-17): a base64url value of 43 characters.
const QR_TOKEN_PARAM = /([?&]t=)[\w-]{16,}/g;

// The manage token of a booking stands in two paths (add-public-booking-modal design D10 · P3-RULE-10 ·
// CG-OBS-03): the API's `/public/bookings/<token>` and the page `/booking/<token>` (with or without a
// locale before it). The whole segment goes, whatever its length or what sticks to it: a pasted `.`, `)` or
// `%0A` makes a 44-character segment. `/public/booking/<word>` (the options and availability reads, singular)
// carries no token, so a `/public` right before `/booking/` is left alone.
const TOKEN_PATH = /((?:\/public\/bookings|(?<!\/public)\/booking)\/)[^/?#\s"'<>\\]+/g;
const TOKEN_MASK = '***';

/** A manage token in a path or in a text that holds one, its whole path segment replaced by `***`. */
export const redactTokenPaths = (text: string): string =>
  text.replace(TOKEN_PATH, `$1${TOKEN_MASK}`);

/**
 * E-mail addresses, Myanmar mobile numbers in any spacing, runs of 8+ digits, the `t` value of a
 * poster address and the manage token of a booking path replaced.
 */
export const redactText = (text: string): string =>
  redactSignedUrls(redactTokenPaths(text).replace(QR_TOKEN_PARAM, `$1${REDACTED}`))
    .replace(EMAIL, REDACTED)
    .replace(MM_PHONE, REDACTED)
    .replace(LONG_DIGITS, REDACTED);

const DENIED = new Set<string>(REDACTED_KEYS);

const withoutDenied = (record: object) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => !DENIED.has(key.toLowerCase())));

/** The URL without its query string or fragment. */
export function withoutQuery(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

/** The parts of a Sentry event this scrubber reads (structurally typed — no SDK import here). */
export interface ScrubbableEvent {
  message?: string | undefined;
  transaction?: string | undefined;
  request?: { url?: string | undefined; method?: string | undefined } | undefined;
  exception?: { values?: { value?: string | undefined }[] | undefined } | undefined;
  extra?: object | undefined;
  user?: unknown;
  breadcrumbs?: unknown;
  contexts?: object | undefined;
}

/** `beforeSend`: a copy of the event with nothing of the list above in it. */
export function scrubEvent<E extends ScrubbableEvent>(event: E): E {
  const { request, exception, extra, contexts } = event;
  const scrubbed = Object.assign({}, event);
  if (event.message !== undefined) scrubbed.message = redactText(event.message);
  if (request !== undefined) {
    scrubbed.request = {
      ...(request.url === undefined ? {} : { url: redactTokenPaths(withoutQuery(request.url)) }),
      ...(request.method === undefined ? {} : { method: request.method }),
    };
  }
  if (event.transaction !== undefined) scrubbed.transaction = redactTokenPaths(event.transaction);
  if (exception?.values !== undefined) {
    scrubbed.exception = {
      ...exception,
      values: exception.values.map((value) =>
        value.value === undefined ? value : { ...value, value: redactText(value.value) },
      ),
    };
  }
  if (extra !== undefined) scrubbed.extra = withoutDenied(extra);
  if (contexts !== undefined) scrubbed.contexts = withoutDenied(contexts);
  delete scrubbed.user;
  delete scrubbed.breadcrumbs;
  return scrubbed;
}
