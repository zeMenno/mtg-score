# Architecture

How the code is organised and which rules keep it that way. Product behaviour lives in
[SPEC.md](./SPEC.md); phase scope in [PHASES.md](./PHASES.md).

## Layers and the dependency rule

```
          ┌─────────────────────────────────────────────┐
          │ src/ui      React screens, components, hooks │
          │             platform helpers (PWA, wake lock,│
          │             fullscreen, install), router     │
          └───────┬─────────────┬───────────────┬────────┘
                  │             │               │
          ┌───────▼──────┐ ┌────▼─────┐  ┌──────▼──────┐
          │ src/store    │ │ src/i18n │  │ src/net     │  Trystero transport, room protocol
          │ Zustand      │ │ t(), en/ │  │ src/data    │  Dexie, prefs, Scryfall client
          └───────┬──────┘ │ nl.json  │  └──────┬──────┘
                  │        └──────────┘         │
          ┌───────▼─────────────────────────────▼──────┐
          │ src/core   pure TypeScript domain          │
          │            events, reducer, rules, ids …    │
          └─────────────────────────────────────────────┘
```

Arrows point at what a layer may import. `src/core` imports nothing but other `src/core` files.

| Folder      | Contains                                                                                             | May import                            |
| ----------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `src/core`  | Event types, reducer, rules engine, danger levels, bracket logic, stats math, ids (`ids/ulid.ts`)    | only `src/core`                       |
| `src/store` | Zustand stores fed by the core reducer; device settings (`settings.ts`)                              | core, data, net (types), i18n (types) |
| `src/data`  | Dexie database and repositories (P1+), localStorage prefs (`prefs.ts`), Scryfall client (P5)         | core                                  |
| `src/net`   | Transport interface + Trystero implementation, room protocol (P3); relay list handling (`relays.ts`) | core                                  |
| `src/i18n`  | `translate.ts` (pure), `en.json`, `nl.json`, `useT()`                                                | store                                 |
| `src/ui`    | Screens, components, hooks, router, platform helpers, theme tokens                                   | everything above                      |

## The `src/core` boundary

`src/core` is the part that must never be wrong: state is always derived from the event log by
pure functions, so it can be unit-tested and property-tested exhaustively and replayed identically
on every device in a room.

Rules:

1. **No framework, IO or browser imports.** Not React, Zustand, Dexie, Motion, Trystero, the QR
   encoder, `virtual:*` modules or Node built-ins. Not `ui/`, `net/`, `data/`, `store/` or `i18n/`.
2. **No browser or IO globals**: `window`, `document`, `navigator`, `localStorage`,
   `sessionStorage`, `indexedDB`, `location`, `history`, `fetch`, `WebSocket`,
   `RTCPeerConnection`, `self`, `globalThis`, `crypto`, `performance`, timers,
   `requestAnimationFrame`, `process`.
3. **Deterministic**: no `Date.now()` and no `Math.random()`. Time comes in on events (`at`), and
   randomness is passed in as a `RandomSource` (`() => number` in `[0, 1)`). Example:
   `ulid(Date.now(), Math.random)` is called **outside** core; core only offers
   `ulid(time, random)` and `monotonicUlid(random)`.
4. Test files inside core may also import `vitest` and `fast-check`.

Enforcement, two independent layers:

- **ESLint** (`eslint.config.js`): `no-restricted-imports`, `no-restricted-globals` and
  `no-restricted-properties` on `src/core/**`.
- **A scanning unit test** (`test/architecture/core-purity.test.ts` + `scanCore.ts`): parses every
  file in `src/core` with the TypeScript compiler and fails on any import that is not a relative
  path inside `src/core` (allowlist, so a new package is blocked by default), on references to the
  globals above that are not local declarations (a parameter called `history` is fine), and on
  `Date.now` / `Math.random`. The scanner has its own tests proving it catches each case.
- **Coverage gate**: `npm test` fails unless `src/core/**` has 100 % statements, branches,
  functions and lines (Vitest + v8).
- Core unit tests run in the Vitest `node` project (no DOM), so an accidental browser global
  would also fail at runtime.

## Routing and the base path

- Production URL: `https://zemenno.github.io/mtg-score/`; Vite `base` is `/mtg-score/` (also in
  dev and preview so every environment matches). Internal URLs always go through
  `import.meta.env.BASE_URL` — in the router that is `BASE_URL` / `toHref()`.
- `src/ui/router`: a ~100-line History-API router. Routes: `/` (home), `/new` (game setup),
  `/game` (the board; redirects to `/new` when there is no game), `/settings`,
  `/r/:room` (exactly 6 digits; `?display` = TV view), everything else → not-found screen.
  `matchRoute` / `pathFor` / `toHref` are pure and unit-tested; `navigate(path, {replace})`,
  `<Link to>` and `useRoute()` wrap them.
- Deep links on a first visit: GitHub Pages answers unknown paths with `404.html` (status 404).
  The build copies `index.html` to `dist/404.html` (`vite-plugins/ghPages.ts`), so the app boots
  and routes client-side. After the first visit the service worker serves `index.html` for every
  navigation (Workbox `NavigationRoute`), online or offline, with status 200.
- `vite preview` mimics GitHub Pages (`ghPagesPreview` plugin): exact file → `.html` →
  directory `index.html` → directory redirect → `404.html` with status 404, and `/mtg-score` →
  301 `/mtg-score/`. E2E tests run against this, so the first-visit path is tested as deployed.

## PWA

- `vite-plugin-pwa` in `generateSW` mode, `registerType: 'prompt'`. The first install calls
  `clients.claim()`, so the page is controlled (and offline-capable) right after the first load.
  Later versions wait; `PwaToast` offers "Update" (never reloads a running game by itself).
- Precache: all JS, CSS, HTML (except `404.html`), icons and the manifest. Runtime caching for
  Scryfall images is added in P5.
- Manifest: `vite-plugins/manifest.ts` (name, start_url/scope/id = base, standalone, dark theme,
  icons 192/512/maskable 512). Icons are rendered from code by `npm run icons`
  (`scripts/generate-icons.mjs`, sharp) and committed under `public/`.
- Install: `listenForInstallPrompt(window)` runs in `main.tsx` before React renders and stores
  `beforeinstallprompt`; `useInstall()` drives the "Install app" button and the iOS
  "Share → Add to Home Screen" hint (hidden when standalone or dismissed).
- Wake Lock: `createWakeLock({navigator, document})` (framework-free) + `useWakeLock(enabled)`.
  Re-acquires on `visibilitychange` → visible while wanted; missing API / refusal → state
  `unsupported` / `error`, never an exception.
- Fullscreen: `toggleFullscreen()` / `useFullscreen()`; the toggle hides where the API is missing
  (iPhone Safari).

## Settings and storage

| localStorage key            | Values                                                        | Used by                     |
| --------------------------- | ------------------------------------------------------------- | --------------------------- |
| `mtgscore.lang`             | `en` \| `nl` (absent = automatic from the browser)            | i18n                        |
| `mtgscore.theme`            | `dark` \| `oled`                                              | `<html data-theme>`         |
| `mtgscore.relays`           | JSON array of `ws://`/`wss://` URLs (absent = default relays) | P3 signalling; e2e seeds it |
| `mtgscore.iosHintDismissed` | `1`                                                           | install hint                |
| `mtgscore.autoConfirm`      | `1` (absent = off)                                            | knockout auto-confirm       |
| `mtgscore.deviceId`         | stable device id (generated once)                             | rooms, host elections       |
| `mtgscore.playerName`       | the name this device plays under in rooms                     | rooms                       |
| `mtgscore.calm`             | `1` (absent = off)                                            | Calm mode (P4)              |
| `mtgscore.sound`            | `1` (absent = off)                                            | sound effects (P4)          |
| `mtgscore.vibration`        | `0` (absent = on)                                             | vibration (P4)              |
| `mtgscore.danger`           | JSON danger thresholds (absent = defaults)                    | danger levels (P4)          |

Access goes through `src/data/prefs.ts` (never throws when storage is unavailable). Games,
roster, decks and stats go to IndexedDB (Dexie) from P1.

## Game state, persistence and the store (P1)

```
UI input ──► store action ──► EventDraft ──► core appendLocal (stamp id/at/turn/seq, reducer)
                                                   │
                     Zustand `useGame` ◄── state ──┤
                                                   └──► data/games.appendEvents (IndexedDB, queued)
```

- **Core** (`src/core/game`): `types.ts` (event union, every spec type; P1 implements
  created/configured/started/life/reverted/ended, the rest are rejected as `unsupported`),
  `reducer.ts` (`applyEvent`, `checkEvent` → `RejectionCode`), `log.ts` (`prepareEvent` →
  `sequenceEvent` for host-sequenced rooms, `appendLocal` for single-device), `replay.ts`
  (`replay`, `replayFrom`, `restore`, snapshots every 50), `undo.ts`, `history.ts`, `setup.ts`.
  `src/core/input` (batching, hold/swipe/wheel math) and `src/core/table/layout.ts` (preset
  layouts, rotation, editor geometry) are pure too.
- **Undo** is `event/reverted`. Each remembered (revertible) event has a `blockers` count of active
  reverts targeting it; its effect is applied iff the count is 0. Reverting a revert is a redo.
- **IndexedDB** (`src/data/db.ts`, database `mtg-score`, schema v2): `games` (record per game incl.
  the device-local seat `arrangement`), `events` (`[gameId+seq]`, never overwritten), `snapshots`
  (newest 2 per game), `roster`, `meta` (`currentGameId`). Schema versions are append-only with an
  upgrade function and a test (`db.test.ts`).
- **Store** (`src/store/game.ts`): `useGame` holds the log, the derived `game` state and the
  pending life input; writes go through one promise queue so they land in order. `savedSeq` /
  `writing` (rendered as `data-saved-seq` / `data-writing` on `game-screen`) tell tests and UI
  when everything is on disk.

## Commander rules (P2)

- **State v2** (`STATE_VERSION = 2`, older snapshots are ignored and the log replayed): per seat
  `commanderDamage` (key `cmdrKey(fromSeat, commanderIdx)` = `"2:1"`), `counters` (keys
  `poison|energy|experience|rad|tickets|storm`, `mana:<W|U|B|R|G|C>`, `tax:<idx>`,
  `custom:<id>`), `customCounters` (key → name), `citysBlessing`, `speed`, `out` (knockout);
  game-wide `monarch`, `initiative`, `dayNight`. Records drop entries that return to 0, so undo
  gives back an identical state.
- **Additive events** (`life/changed`, `cmdr/damage`, `counter/changed`, `table/action`) toggle
  a delta. `cmdr/damage` changes damage and life in one event. Counters and commander damage
  never go below 0: a new event or a revert that would do that is rejected with `range`.
- **Register events** (`token/moved`, `counter/named`, `player/eliminated`, `player/revived`;
  `src/core/game/registers.ts`) set a slot (the Monarch, Bas's speed, Kim being out …). A slot
  always holds the value of its newest event that is not undone, so undo and redo work in any
  order. `token/moved` carries `from` (rejected as `stale` when it no longer matches).
- **Table actions** expand inside the reducer (`tableAction.ts`). The expansion is stored on the
  log entry (`LogEntry.changes`) because it depends on who was still in the game at that moment.
  Eliminated targets lose nothing and add nothing to drain/lifelink gains.
- **Rules engine** (`src/core/rules/knockout.ts`): `suggestions(state)` (knockouts by cause
  commander > poison > life, then last player standing), `pendingSuggestions(state, dismissals)`
  (the end only once no knockout waits), `pruneDismissals`, `dismissNew` and `confirmDraft`.
  Suggestions are never applied by the reducer. "Not yet" dismissals (key → condition signature)
  live in the store and on the game record (`games.dismissed`, device-local).
- **UI**: `SeatPanel` (dialog turned to face the seat) with tabs for damage taken, attack plus
  table actions, counters, and tokens. Number changes stay pending until Apply or close, then
  become one event each. `TablePanel` handles day/night, token holders and auto-confirm
  (`mtgscore.autoConfirm`). `SeatKnockoutPrompt` and `EndGamePrompt` run on
  `useConfirmCountdown`.

## Rooms (P3)

- **Transport** (`src/net/transport.ts`): join/leave/send/onMessage/onPeerJoin/onPeerLeave. The
  real one is Trystero over Nostr (`trystero.ts`, room `cmdr-<number>`, the number as the
  password); `MemoryHub` connects transports in memory for tests. The protocol never knows which.
- **Protocol** (`src/core/room`, pure): `RoomNode` is a state machine driven by method calls and
  `tick(now)`; it talks out only through `RoomPorts` (send, emit an effect). The host orders every
  accepted intent (seq), guests show their own intents optimistically until confirmed, catch up
  from heartbeats, and elect a new host after 6 s of silence (`election.ts`). `RoomView.quietSeq`
  marks events that arrived all at once (reload, catch-up snapshot, pushed or swapped log), so
  animations skip them. `testnet.ts` simulates drops, duplicates, delays and kills.
- **Session and stores**: `RoomSession` (`src/net/session.ts`) wires a node to a transport,
  timers, online/visibility events and IndexedDB (`src/data/rooms.ts`). `src/store/room.ts`
  mirrors the node; `src/store/roomGame.ts` puts the room's game behind the `GameStore` interface,
  so board components work unchanged in rooms (`GameStoreProvider`).

## Animations (P4)

- **Core** (`src/core/anim`, `src/core/rules/danger.ts`, pure and fully covered):
  - `danger.ts`: levels normal/warning/critical/lethal (lethal = a knockout is being asked),
    thresholds relative to the starting life and adjustable (`normalizeThresholds`), the
    heartbeat period (1.5 s at warning, 1 s → 0.5 s through critical) and the sources that glow.
  - `moments.ts`: what an event visibly did, from the states before and after it (life, commander
    hit, defeat, revive, turn pass, Monarch/Initiative move, victory). Comparing states makes undo
    play in reverse for free. A game's first turn is not a moment.
  - `cursor.ts`: plays each event once per device: only events after the last one passed, only
    when they are newer than `quietSeq`, and never for a new game id, a swapped or shorter log,
    or a batch of more than 20 events. The first log a view sees is history.
  - `schedule.ts`: durations, a seat's newer hit restarts its effect, a revive cancels its defeat,
    the victory waits for running defeats, shake strength and vibration patterns.
- **UI** (`src/ui/anim`): `AnimProvider` wraps each game view (board, phone, TV, spectator) and
  feeds the board store's confirmed log into `createAnimEngine` (cursor + schedule + timers).
  Components read running animations with `useRunning`. `SeatFxBack` (desaturated art, vignette
  with the heartbeat as the CSS variable `--heartbeat`, embers) sits under a seat's content and
  needs an `isolate` parent; `SeatFxFront` (hit flash, slash, defeat per cause or reversed as the
  revive, the killer's flash, the Calm-mode label) sits on top. `useShake` uses the Web
  Animations API. `AnimOverlay` draws the victory, token flights and the turn marker between
  `[data-anim-seat]` elements. One `ParticleCanvas` (in `App`) draws `particles.ts`: at most
  300, and the loop stops when the field is empty. `anim.css` animates only opacity and
  transform; `:root[data-calm='true']` (Calm mode or `prefers-reduced-motion`) turns off movement,
  and `MotionConfig` follows it for the `motion` layout animations (strip and TV grid reflow).
- **Feedback** (`feedback.ts`): `navigator.vibrate` for the own seat's moments (Android only),
  synthesized Web Audio sounds (off by default), an optional quiet heartbeat for a phone's own
  critical seat.
- **Test seams**: `anim-stats` (hidden; `data-<kind>` = how many moments of that kind played on
  this device), the canvas's `data-emitted` / `data-running`, `data-danger` on seats, and
  `<prefix>-danger|hit|slash|defeat|revive-fx|killer|danger-label` per seat.

## i18n

`t(key, params)` from `useT()`. Flat keys (`area.name`), `{param}` interpolation, CLDR plurals via
`key_one` / `key_other` + `count`. `MessageKey` is derived from `en.json`, so an unknown key is a
type error. Missing NL strings fall back to English. A unit test keeps `nl.json` in sync with
`en.json` (same keys, same placeholders, nothing empty). Never hard-code user-visible text.

## Design tokens

`src/ui/theme/tokens.css` (Tailwind v4 `@theme`): surfaces (`canvas`, `surface`, `raised`,
`line`), text (`ink`, `ink-muted`), `accent`, status colours, 8 seat colours, a viewport-scaled
type scale for reading across a table (`text-life`, `text-life-sm`, `text-display`, `text-title`,
`text-seat`), `spacing-tap` (44 px) and `radius-seat`. The OLED theme overrides the surfaces with
true black via `:root[data-theme='oled']`.

Seat colours (`src/ui/theme/seats.ts`, mirrored in CSS and checked by a test) are chosen so every
pair stays apart (CIEDE2000 ≥ 12) under normal vision and simulated protanopia, deuteranopia and
tritanopia, with ≥ 4.5:1 contrast on the dark surfaces; each seat also has a shape so colour is
never the only cue.

## Testing

| Kind                         | Where                                  | Runner                                                                                                                                                      |
| ---------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core unit + property tests   | `src/core/**/*.test.ts`                | Vitest `node` project, 100 % coverage gate                                                                                                                  |
| Architecture / build / icons | `test/**`, `vite-plugins/**/*.test.ts` | Vitest `node` project                                                                                                                                       |
| UI, hooks, stores, i18n      | `src/**/*.test.tsx?` outside core      | Vitest `dom` project (jsdom, Testing Library)                                                                                                               |
| End-to-end                   | `e2e/*.spec.ts`                        | Playwright, Chromium, projects `phone` (Pixel 7) and `desktop`, against `vite preview` of the production build on port 4173 with the service worker enabled |
| Multi-device rooms           | `e2e/room-*.spec.ts`                   | Playwright project `rooms`: several browser contexts per test, real WebRTC over a local Nostr relay (`e2e/servers/nostr-relay.mjs`)                         |
| Visual snapshots             | `e2e/__screenshots__/`                 | `toHaveScreenshot` with text and icons hidden (`e2e/fixtures/snapshot.css`), one baseline per project for all platforms                                     |

`e2e/fixtures.ts` provides `test` (fails on any uncaught page error), `app(path)`,
`expectNoConsoleErrors` and `waitForServiceWorker`.
