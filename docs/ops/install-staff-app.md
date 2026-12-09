# Put the staff app on a phone's Home Screen

## Purpose

Set up a barber's or a manager's phone so that the staff app opens like an app, without browser bars
(D-PLT-10 · D-PLT-06 · add-pwa-install). The staff can read the same steps in the app itself: **More ›
App ထည့်နည်း** on a phone, the user menu › **Install app** on a larger screen.

## When

- A new phone is given to a member of staff.
- A phone was reset, or the app icon was removed from the Home Screen.

## Before you start

- The phone has the staff address (`APP_ORIGIN`, for example `https://app.<domain>`) and the person's
  sign-in (Google, or an e-mail code — D-AUTH-01).
- **Android:** Chrome. **iPhone:** Safari — other iPhone browsers cannot add the app to the Home Screen.
- The staff app has no service worker and no offline mode in V1 (D-VIS-13): an installed app loads every page
  from the server, as a browser tab does, so the phone needs a connection.

## Steps

**Android (Chrome)**

1. Open the staff address in Chrome.
2. If the first page shows the card "Add Point to your Home Screen to open it like an app.", tap **Show me
   how**. Otherwise open **More › App ထည့်နည်း**.
3. Tap **Install** (**ထည့်မည်**) when it is shown. When it is not, tap ⋮ at the top right, then **Install app**
   or **Add to Home screen**.
4. Open **Point** from the Home Screen. It opens on Today, without the browser bars.

**iPhone (Safari)**

1. Open the staff address in Safari.
2. Tap **Share**, then **Add to Home Screen**.
3. Open **Point** from the Home Screen.
4. **Sign in again inside the app.** The Home Screen app keeps its own storage and does not share Safari's
   sign-in (ADR-005). It stays signed in afterwards (D-AUTH-06).

Tell the person two things about an iPhone:

- Receipts are shared as PDF; printing is done from an Android phone (D-PAY-07).
- Notifications are under the bell inside the app (D-NTF-01).

**Pilot note.** Until `add-android-shell` (#73) makes Google sign-in work inside the installed iPhone app, an
iPhone user who signs in with Google stays in Safari and does not install the app. The guide's iPhone steps
exist, but the first-login tip is not offered to an iPhone.

## Check

- The icon on the Home Screen is labelled **Point**.
- The app opens on Today with no address bar.
- On an iPhone, the bottom navigation ends above the home indicator, and the page is still signed in after the
  app was closed and opened the next day.

## If it fails

- **No Install button and no "Install app" in the Chrome menu:** the page may be open in a private window or an
  in-app browser. Open the address in Chrome itself.
- **An iPhone shows a page screenshot as the icon:** the manifest was not read. Open
  `<APP_ORIGIN>/manifest.webmanifest` in Safari; it must show a JSON document without asking to sign in. If it
  redirects to the sign-in page, the web app's `proxy.ts` no longer lists it among the open staff paths.
- **The icon is a plain dark square:** that is the placeholder, until the owner's logo arrives (below).

## Replacing the icons with the owner's logo

The owner's logo files replace four files of `apps/web/public/icons/`, **under the same names**; no code
changes (PW1 · ADR-003 action item 2). Until then they are plain squares in the `--primary` colour of
`packages/ui/tokens.css`, written by `apps/web/scripts/placeholder-icons.mjs`.

| File                    | Size (px) | Used by                           | Note                                                                               |
| ----------------------- | --------- | --------------------------------- | ---------------------------------------------------------------------------------- |
| `icon-192.png`          | 192 × 192 | the manifest, purpose `any`       | the logo on its own background                                                     |
| `icon-512.png`          | 512 × 512 | the manifest, purpose `any`       | the same artwork at 512 px                                                         |
| `icon-maskable-512.png` | 512 × 512 | the manifest, purpose `maskable`  | full-bleed background; keep the logo inside the central circle of 80 % of the side |
| `apple-touch-icon.png`  | 180 × 180 | the Home Screen icon of an iPhone | square, no transparency (an iPhone fills transparent pixels with black)            |

After the files are replaced, the unit test of the placeholder pixels (`apps/web/lib/pwa/icons.test.ts`) is the
one test that fails — it is the placeholder test and is removed with the placeholders. Phones that already
installed the app keep the old icon until it is removed and added again.
