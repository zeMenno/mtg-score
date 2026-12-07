# Progress log

Each phase agent appends a section using this template:

```
## P<n> <name> — <date>
**Built:** bullet list mapped to the PHASES.md items
**Tests:** unit N (core coverage %), e2e N — list of e2e specs and the cases they cover
**Deviations from spec:** …
**Not testable in the sandbox / manual checks for a release:** …
**Notes for later phases:** test ids, APIs, gotchas
```

## P0 Foundations — 2026-12-07

**Built:**

- **Tooling:** Vite 8 + React 19 + TypeScript 6 (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) + Tailwind v4 (`@tailwindcss/vite`). ESLint 10 flat config (typescript-eslint strict + stylistic type-checked, react-hooks 7, react-refresh, prettier) + Prettier. Vitest 5 with two projects (`node` for core/architecture/build tests, `dom` = jsdom for UI) and v8 coverage with a 100 % gate on `src/core/**`. Playwright 1.63.0 (pinned to the preinstalled Chromium 1243), projects `phone` (Pixel 7) and `desktop` (1280×800), webServer = `npm run build && npm run preview` (port 4173, base `/mtg-score/`). TS project references: `tsconfig.app.json` (src, no tests), `tsconfig.test.json` (src tests + `test/`), `tsconfig.node.json` (configs, scripts, vite-plugins, e2e).
- **Dependencies for later phases installed and locked:** zustand, dexie, motion, trystero, uqr (QR encoder), workbox-window; dev: fast-check, @testing-library/{react,dom,jest-dom,user-event}, @axe-core/playwright, ws (+types), sharp, yaml, @action-validator/cli.
- **Scripts:** `dev`, `build`, `preview`, `lint` (eslint + prettier --check + `lint:workflows`), `typecheck`, `test`, `test:e2e`, plus `format`, `test:watch`, `icons`, `lint:workflows`.
- **GitHub Actions:** `ci.yml` (push/PR: lint, typecheck, unit + coverage, build, `playwright install --with-deps chromium`, e2e, report artifacts), `pages.yml` (push to main: configure-pages, build, `cp index.html 404.html`, `.nojekyll`, upload-pages-artifact, deploy-pages), `release.yml` (tag `v*`: build, zip `dist/` as `mtg-score-<tag>.zip`, `gh release create --generate-notes --verify-tag`). All three validated by `action-validator` (part of `npm run lint`).
- **PWA shell:** manifest "MTG Score" (standalone, theme/background `#0b0d12`, id/scope/start_url `/mtg-score/`, icons 192/512/maskable-512), generateSW precache of the app shell, `clientsClaim` on first install, `prompt` update strategy with an "Update" toast, "Ready to work offline" toast. Install button from `beforeinstallprompt` (captured before React renders) + iOS/iPadOS "Share → Add to Home Screen" hint (hidden when standalone, dismissible, persisted). Wake Lock helper (re-acquire on visibilitychange) and fullscreen toggle in the top bar of every screen.
- **Icons:** generated from code by `scripts/generate-icons.mjs` (eight seat-coloured arcs around a heart): `public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (80 % safe zone, full bleed), `public/apple-touch-icon.png` (180, opaque), `public/favicon.ico` (16/32/48), `public/favicon.svg`; SVG sources in `assets/`.
- **Design tokens:** `src/ui/theme/tokens.css` (Tailwind `@theme`): surfaces, ink, accent, status colours, 8 seat colours, table-reading type scale (`text-life`, `text-life-sm`, `text-display`, `text-title`, `text-seat`), `spacing-tap` = 44 px, `radius-seat`; dark (default) and OLED (true black) themes. Seat palette in `src/ui/theme/seats.ts` with a shape per seat; colour helpers (`contrastRatio`, `readableTextOn`) in `src/ui/theme/color.ts`.
- **i18n:** `src/i18n/translate.ts` (pure: interpolation, CLDR plurals, EN fallback, locale resolution), `en.json` + full `nl.json`, `useT()` / `useLocale()` / `createT()`. `MessageKey` type derived from `en.json`. `<html lang>` and document titles follow the locale.
- **Router:** `src/ui/router` — `/`, `/game`, `/settings`, `/r/:room` (6 digits, `?display`), not-found screen; base-path aware (`BASE_URL`, `toHref`, `navigate`, `<Link>`, `useRoute`), focus moves to the screen heading after navigation. `404.html` emitted by the build (`vite-plugins/ghPages.ts`); `vite preview` mimics GitHub Pages (unknown path → 404.html with status 404, `/mtg-score` → 301).
- **Core purity:** ESLint `no-restricted-imports` / `no-restricted-globals` / `no-restricted-properties` (`Date.now`, `Math.random`) on `src/core/**`, plus the allowlist-based scanner test `test/architecture/core-purity.test.ts` (TypeScript AST, with scope resolution) that has its own violation tests. First core module: `src/core/ids/ulid.ts` (pure ULID with injected clock/randomness, monotonic generator).
- **Screens:** home (app name, tagline, "New game" → `/game`, "Join room" 6-digit form → `/r/<n>`, install button / iOS hint, settings link), settings (language auto/EN/NL, theme dark/OLED, relay override textarea with validation stored in `mtgscore.relays`, version), placeholder game screen (holds the wake lock, shows its state), placeholder room screen (number, display badge), not-found.
- **Docs:** `docs/ARCHITECTURE.md` (layers, the `src/core` boundary and its enforcement, routing/base path, PWA, storage keys, i18n, tokens, testing).

**Tests:** unit 289 in 27 files (coverage 100 % statements/branches/functions/lines on everything measured, `src/core` gate 100 %); e2e 110 (55 per project × `phone` + `desktop`), 3× repeat run also green.

- `e2e/home.spec.ts` — home renders with entry points, lang/theme attributes; no console errors **or warnings** on load (after SW install); no horizontal overflow; every control ≥ 44×44 px; New game → `/game`; Join room accepts only 6 digits (filtering, disabled submit, Enter ignored when incomplete) → `/r/123456`; settings and back incl. browser back/forward and heading focus; each screen without console errors.
- `e2e/routing.spec.ts` — first-visit deep link `/mtg-score/r/123456` gets status 404 (404.html) and routes to the room; `?display`; trailing slash; `/settings` and `/game` deep links; invalid paths (`r/12345`, `r/abcdef`, `r/1234567`, `does/not/exist`) → not-found with a working home link; `/mtg-score` redirect; room link after first visit.
- `e2e/pwa.spec.ts` — manifest linked, served as `application/manifest+json`, parses, required fields, all icons 200 `image/png` with the declared pixel sizes; favicons/apple-touch-icon load, theme-color; SW registers with scope `/mtg-score/`, script `sw.js`, controls the page; offline-ready toast + close; **offline** (context.setOffline + reload) home with styles, room deep link (status 200 from the SW), settings and `?display`, in-app navigation + not-found, a new tab.
- `e2e/settings.spec.ts` — EN → NL → EN persists across reloads (heading, `<html lang>`, title, localStorage, home text); automatic language from an `nl-NL` browser; OLED theme (black canvas, theme-color) persists; relay override validation/save/reload/reset; relay override seeded via `addInitScript` is picked up; version shown.
- `e2e/install.spec.ts` — install button hidden by default; synthetic `beforeinstallprompt` shows it, click calls `prompt()` once, hides after accept; hides after dismiss and reappears on a new offer; `appinstalled` hides it; event fired before render is still captured; iOS hint on iPhone 14 (dismiss persists across reload), iPad, iPadOS desktop mode (Mac UA + touch), not on a real Mac, Dutch text in `nl-NL`, not when `navigator.standalone`.
- `e2e/platform.spec.ts` — wake lock (stubbed `navigator.wakeLock` + controllable visibility): requested with `'screen'` on the game screen, re-requested on every hidden → visible cycle, released when leaving the game and not re-acquired outside it, not requested elsewhere, missing API → "unsupported" without errors, refused request → "error" + retry on visibility, no console errors; fullscreen toggle calls `requestFullscreen` and exits (real headless fullscreen), present on every screen, hidden when `fullscreenEnabled` is false, refused request leaves the app usable.

**Deviations from spec:**

- `npm run build` is `vite build` only (type checking is `npm run typecheck`, run separately in CI and before commits).
- `npm run lint` also validates the workflow files (`action-validator`).
- TypeScript is pinned to `~6.0.3` (not 7.x): typescript-eslint 8 supports `<6.1`.
- Seat colours: CIEDE2000 ≥ 12 for every pair under all simulated CVD types (Okabe–Ito only reaches ≈ 7); seat colour on the `raised` surface is held to the WCAG non-text 3:1, on canvas/surface to 4.5:1.
- `npm audit` reports 4 moderate advisories in `glob`/`minimatch` pulled in by `workbox-build` (build-time only, via vite-plugin-pwa); the only "fix" downgrades workbox-build. Not shipped to users.

**Not testable in the sandbox / manual checks for a release:**

- Real install flows: Android Chrome install prompt, iOS Safari "Add to Home Screen" and launching the installed PWA (standalone display, splash, icon masking).
- Real Wake Lock on devices (screen actually stays on; re-acquire after screen-off on an installed iOS app).
- Fullscreen on Android Chrome / iPad Safari.
- GitHub Pages deployment and the release workflow (run on GitHub; YAML validated locally only).
- Offline after first load on real iOS and Android, including an app update via the "Update" toast (needs two deployed versions).

**Notes for later phases:**

- **Test ids:** `home-screen`, `home-new-game`, `home-join-form`, `home-join-input`, `home-join-submit`, `nav-home`, `nav-settings`, `screen-title`, `fullscreen-toggle`, `install-button`, `ios-install-hint`, `ios-install-hint-dismiss`, `pwa-offline-ready-toast`, `pwa-update-toast`, `pwa-update-reload`, `pwa-toast-close`, `settings-screen`, `settings-language`, `settings-theme`, `settings-relays`, `settings-relays-save`, `settings-relays-reset`, `settings-relays-error`, `settings-relays-saved`, `settings-relays-summary`, `app-version`, `game-screen`, `wakelock-status` (`data-state` = active/inactive/unsupported/error), `room-screen` (`data-role` = player/display), `room-number`, `room-display-badge`, `not-found-screen`, `not-found-home`.
- **localStorage keys** (`src/data/prefs.ts` → `PREF_KEYS`): `mtgscore.lang`, `mtgscore.theme`, `mtgscore.relays` (JSON array of ws/wss URLs; read with `parseRelayOverride`, or `useSettings.getState().relays`), `mtgscore.iosHintDismissed`.
- **APIs:** `ulid(time, random)` / `monotonicUlid(random)` / `decodeTime` / `isUlid` in `src/core/ids/ulid.ts` — call with `Date.now()` and a crypto-backed `RandomSource` from outside core. `navigate(path, {replace})`, `<Link to>`, `useRoute()`, `pathFor(route)`, `isRoomNumber` in `src/ui/router`. `useT()` / `createT(locale)`; add keys to **both** `en.json` and `nl.json` (unit test enforces). `useWakeLock(enabled)` (P1: use on the board), `useFullscreen()`, `SEAT_COLORS` / `seatColorVar(n)` / `readableTextOn(hex)`, `buttonClass` / `inputClass` / `cardClass` in `src/ui/components/styles.ts`, `AppShell` for screen chrome.
- **E2E helpers** (`e2e/fixtures.ts`): import `test`/`expect` from `./fixtures` (fails on uncaught page errors), `app(path)` builds `/mtg-score/<path>` (the Playwright `baseURL` already includes `/mtg-score/`, so never `page.goto('/x')`), `expectNoConsoleErrors(consoleLog)`, `waitForServiceWorker(page)`. A first-visit deep link logs Chromium's "Failed to load resource: 404" for the document (by design: GitHub Pages behaviour) — console-error tests should enter through `app()` and navigate in-app. `webServer` is an array; P3 can append the local Nostr relay server.
- The `/game` and `/r/:room` screens are placeholders that P1 / P3 replace; keep their test ids (`game-screen`, `room-screen`, `room-number`, `wakelock-status`) or update the P0 e2e specs accordingly.
- Vitest: core tests run in the `node` project (no DOM); UI tests in `dom` with `test/setup-dom.ts`. `virtual:pwa-register` is aliased to `test/mocks/pwa-register.ts`. Use `stubNavigator(name, value)` from `test/helpers/navigator.ts` for APIs jsdom lacks (`wakeLock`, `serviceWorker`).
