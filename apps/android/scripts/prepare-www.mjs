// `www/` of the Android project: the offline page only (add-android-shell design D9). Run by `pnpm sync`
// before `cap sync`; `APP_ORIGIN` must be set, as for the configuration (design D2).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { appOriginOf } from '../src/config.ts';
import { renderOfflinePage, tokenValue } from '../src/offline-page.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const tokens = readFileSync(join(root, '../../packages/ui/tokens.css'), 'utf8');
const page = renderOfflinePage(readFileSync(join(root, 'offline/offline.html'), 'utf8'), {
  origin: appOriginOf(process.env).origin,
  background: tokenValue(tokens, 'background'),
  foreground: tokenValue(tokens, 'foreground'),
});
mkdirSync(join(root, 'www'), { recursive: true });
writeFileSync(join(root, 'www/offline.html'), page);
