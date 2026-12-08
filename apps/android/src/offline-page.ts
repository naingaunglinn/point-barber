// The one bundled page (add-android-shell design D9 · AS9): shown when the staff host cannot be reached at
// start. The template is filled at build time with the build's `APP_ORIGIN` (the *Retry* target) and the
// `--background` / `--foreground` values of the staff app's tokens, so no colour is written twice.

export interface OfflinePageValues {
  readonly origin: string;
  readonly background: string;
  readonly foreground: string;
}

const PLACEHOLDERS = ['APP_ORIGIN', 'BACKGROUND', 'FOREGROUND'] as const;

/** The value of the first `--<name>: …;` declaration of the token file (the staff app's `:root`). */
export function tokenValue(tokens: string, name: string): string {
  const found = new RegExp(`--${name}:\\s*([^;]+);`).exec(tokens);
  const value = found?.[1]?.trim();
  if (value === undefined || value === '') throw new Error(`--${name} is not in the token file`);
  return value;
}

/** Fills the template; a value that could end its place in the page (quote, tag, `}`) is refused. */
export function renderOfflinePage(template: string, values: OfflinePageValues): string {
  const fill = {
    APP_ORIGIN: values.origin,
    BACKGROUND: values.background,
    FOREGROUND: values.foreground,
  };
  let page = template;
  for (const name of PLACEHOLDERS) {
    const value = fill[name];
    if (/['"<>{};\\]/.test(value))
      throw new Error(`The value of ${name} is not safe to write into the page`);
    page = page.replaceAll(`{{${name}}}`, value);
  }
  return page;
}
