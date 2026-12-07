# Build phases

Derived from `docs/SPEC.md` → Build phases and Feature scope. Each phase is built by its own agent, ends with the full test suite green and a `P<n>:` commit, and leaves the app deployable. Exit criteria that need real hardware (iOS install, mid-range Android fps, a real 3-hour pod night) are approximated by automated proxies and listed as manual checks in PROGRESS.md.

## P0 Foundations
- Vite + TS + React 19 + Tailwind v4, ESLint (flat config) + Prettier, Vitest (+coverage v8), Playwright config (Chromium, phone + desktop projects, `vite preview` webServer).
- GitHub Actions: `ci.yml` (lint, typecheck, unit, build, e2e on push/PR), `pages.yml` (build + deploy to GitHub Pages on push to main), `release.yml` (on tag `v*`: build, zip `dist/`, create GitHub Release with the zip).
- PWA shell: manifest (name "MTG Score", icons 192/512/maskable, theme dark), offline precache via vite-plugin-pwa, install prompt button (beforeinstallprompt) + iOS "Add to Home Screen" hint, Wake Lock helper (re-acquire on visibilitychange), fullscreen toggle.
- Design tokens: seat colours (8, colour-blind-distinguishable), type scale for reading across a table, dark/OLED theme.
- i18n helper `t()` with `en.json` (and an `nl.json` stub kept in sync by a unit test that keys match).
- Client router with `/`, `/game`, `/r/:room`, `/settings` (base-path aware), `404.html` SPA fallback.
- ESLint/no-restricted-imports + scanning unit test that keep `src/core` pure.
- Write down the /core boundary in `docs/ARCHITECTURE.md`.
- Tests: unit (i18n, wake-lock helper with mocked API, router), e2e: app loads, manifest valid and linked, service worker registers, **works offline after first load** (context.setOffline + reload), deep link `/mtg-score/r/123456` resolves, install button behaviour, wake-lock requested when supported.
- Exit: installable empty app that works offline.

## P1 Core counter
- `src/core`: event types, ulid ids, pure reducer, undo via `event/reverted`, snapshot every 50 events.
- Dexie persistence: log written on every event, snapshots, crash-safe reload into the current game; schema versioning + a migration test.
- New game setup: 1–8 players, starting life 20/30/40/custom, names, colours, saved friends roster (add/edit/remove, pick from roster).
- Shared-tablet board: preset layouts for 1–8, seats rotate to face their player, drag-to-arrange table editor with free rotation per seat.
- Life input: tap ±1, hold ±10 with repeat, swipe/scroll, pending delta bubble ("-7") that commits after a short pause, batching rapid taps into one `life/changed`.
- Undo button + full editable history log (plain-language lines; tapping an entry offers revert).
- Wake Lock on during a game, fullscreen.
- Exit: 4-player 40-life game survives a forced reload mid-game; undo works across 100 events. (Both as e2e.)

## P2 Commander rules
- Commander damage matrix per opponent, partners/backgrounds tracked separately, auto life loss in the same event; commander tax per commander.
- Counters drawer: poison, energy, experience, rad, tickets, storm, mana pool (WUBRGC), custom counters.
- Global tokens as movable tokens: Monarch, Initiative, day/night, City's Blessing, speed.
- Rules engine: knockout suggestions (life ≤ 0, ≥ 21 from one commander, ≥ 10 poison, last player standing → game end) with 3 s confirm "Eliminated? ✓ / Not yet", auto-confirm table setting, undo.
- Table actions: each opponent loses X, drain (caster gains total actually lost), lifelink, group damage.
- Exit: rules property tests pass; partner damage never counts as one commander. Playable single-device release.

## P3 Rooms and player phone view
- Transport interface + Trystero implementation (appId, room `cmdr-<number>`, number as password); relay override setting; local Nostr relay for tests.
- Room create (random 6-digit, 1.5 s listen for an existing host → pick another), number + QR for `<base>/r/<number>`, join by typing or URL, lobby (seat claiming, drag seat order, display role), lock room, kick device.
- Protocol: hello / snapshot / intent / event / reject / heartbeat / host/claim; host sequencing; optimistic pending input; reconnect catch-up on visibilitychange with last seq; host handover after 6 s silence (highest seq, tie → lowest device id, epoch + 1; stale epochs ignored; old host rejoins as guest).
- Permissions: trusted table vs own seat; host can fix anything; "changed by host" marking.
- Player phone view: opponent strip, own life, Next turn, Actions sheet (cmdr damage multi-target, each opponent loses X, drain, counters, tax, Monarch/Initiative, dice placeholder ok until P5, concede), player detail sheet with defender-side commander damage entry.
- Turn flow: turn number + running timer, skip eliminated, extra turn, host passes for anyone, 5 s undo toast.
- Spectator mode after defeat; TV display view `/r/<n>?display` (landscape, read-only, ticker).
- Accessibility: axe-core checks on main screens.
- Exit (e2e): full 4-phone game + TV view played to the end with turn passing, where one phone — and in a separate test the host — is killed mid-game, and every device ends with the same log hash (no lost or doubled events). Plus tests for dropped/delayed messages, reject cases, lock/kick, room collision.

## P4 Animations and feel
- Danger levels (normal/warning/critical/lethal pending, thresholds relative to start, adjustable), vignette + heartbeat (CSS var speed), art desaturation, embers.
- Damage/heal: number flip, delta bubble, shake scaled to amount, green glow.
- Defeat variants by cause (life, commander, poison, concede), revive on undo (reverse), board reflow, victory screen, token fly animations.
- Cross-device moments: commander-damage slash, turn handoff marker, tile shatter, "wins" banner.
- Shared particle canvas (≤ 300 particles, loop stops when idle), Calm mode + prefers-reduced-motion (colour + icon + text instead), sound (off by default) and vibration toggles.
- Each animation plays exactly once per event per device, never replayed from a reconnect snapshot (last animated seq).
- Tests: unit for danger-level computation and animation scheduling; e2e visual snapshots for each danger level and defeat end state; once-only across reconnect; reduced-motion; a perf proxy (CDP CPU throttle ×4, 6 critical seats, frame-time budget).

## P5 Table tools and card data
- Dice d4–d20, coin flip, high roll, fair first-player picker (uniform for any count — property test), chess clock with per-player alarm.
- Rewind to the start of any turn; notes per player and per game.
- Scryfall: commander search (autocomplete), art crops as seat backgrounds, offline image cache (Workbox runtime cache + Dexie metadata), card search with oracle text and rulings; artist credit.
- Exit (e2e): commander art still shows offline for previously used commanders.

## P6 Rule zero
- Bracket (1–5) and Game Changer declaration in the lobby, saved per deck (deck library in Dexie).
- Decklist paste import; Moxfield/Archidekt link import (with graceful failure message when the site can't be reached / CORS); Game Changer count via Scryfall `is:gamechanger`.
- Toggles: mass land denial, extra turns, early combos; pod balance indicator; deck swap suggestions.
- Exit: a list with 2 Game Changers declared as Bracket 2 is flagged.

## P7 History and stats
- Game archive, life graph, KO order and causes.
- Pod stats per player and deck, win rate by bracket gap, post-game "felt above its bracket?" vote and calibration.
- Log a past game; JSON export/import; share over a room; recap image (canvas → PNG, Web Share or download).
- Exit: stats for 50 games load < 500 ms; export → import on a fresh context gives identical stats.

## P8 Alternative modes
- Planechase (plane deck from Scryfall, planar die), Archenemy (schemes), Treachery (hidden roles over the room; each phone shows only its own role), Two-Headed Giant (team life), one-player mode, mulligan tracking.
- Exit: each mode playable start to finish on one device and in a room.

## P9 Polish and launch
- Accessibility pass (labels, focus order, contrast, axe clean on every screen), complete NL translation.
- Lighthouse audit (performance, accessibility, best practices, SEO; PWA checks) — target 95+; battery-friendly checks (idle CPU when nothing animates).
- Onboarding tips, landing page, Fan Content Policy notice, Scryfall credit, README with screenshots, CHANGELOG.
- Exit: Lighthouse 95+ in all categories on the production build; full regression suite green; version 1.0.0.
