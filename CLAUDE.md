# mtg-score — Commander Life Counter PWA

Read this file first, then `docs/SPEC.md` (the full product spec — the source of truth), `docs/PHASES.md` (what each phase delivers and how it's tested) and `docs/PROGRESS.md` (what earlier phases built, deviations and known gaps).

## Decisions (resolved open questions from the spec)

- UI: **React 19** + TypeScript (strict). Styling: **Tailwind CSS v4** + CSS custom properties for seat themes.
- Signalling: **Trystero over Nostr** (default public relays). A user setting lets you override the relay list (used by tests to point at a local relay). No TURN at launch; public STUN only. A clear "join via the shared screen instead" message when joining fails.
- Commander damage: **both** the attacker (Actions sheet, multi-target) and the defender (own detail view) are first-class entry flows.
- Languages: **NL + EN** (EN default, NL from browser language or setting). All UI strings go through the i18n helper from P0 on — never hard-code user-visible text in components.
- Free and non-commercial; Fan Content Policy notice; credit Scryfall and artists.
- Hosting: **GitHub Pages** at `https://zemenno.github.io/mtg-score/` (replaces Cloudflare Pages from the spec). Vite `base` is `/mtg-score/` for production builds; always use `import.meta.env.BASE_URL` for internal URLs. SPA deep links like `/mtg-score/r/123456` work via a `404.html` copy of `index.html` plus the service worker navigate fallback.
- Repo: `github.com/zeMenno/mtg-score` (public). Releases are tagged `vX.Y.Z`; a workflow attaches a zip of `dist/`.

## Stack

Vite · React 19 · TypeScript strict · Tailwind v4 · Zustand · Dexie (IndexedDB) · Motion (`motion/react`) · vite-plugin-pwa (Workbox) · Trystero · a small QR encoder · Vitest + fast-check + @testing-library/react · Playwright (+ @axe-core/playwright from P3).

## Layout

```
src/core/     pure domain: events, reducer, rules, danger levels, bracket logic, stats math.
              NO imports from react, trystero, dexie, motion or any browser global (window, document,
              navigator, localStorage, indexedDB). Enforced by ESLint no-restricted-imports/globals
              and by a unit test that scans the folder.
src/net/      transport interface + Trystero implementation, room protocol (host sequencing, handover)
src/data/     Dexie database, repositories, Scryfall client + cache
src/ui/       React components, screens, hooks; src/ui/anim for animation pieces
src/i18n/     t() helper, en.json, nl.json
src/store/    Zustand stores fed by the core reducer
e2e/          Playwright specs, fixtures (Scryfall JSON/images), helpers, local test servers
```

## Commands (must all pass before every commit)

```
npm run lint        # eslint + prettier --check
npm run typecheck   # tsc --noEmit
npm test            # vitest run --coverage   (src/core thresholds: 100% branches/lines/functions/statements)
npm run build       # production build with base /mtg-score/
npm run test:e2e    # playwright against `vite preview` of the production build
```

## Environment constraints (this build sandbox)

- npm registry works. **Public internet does not**: api.scryfall.com, cards.scryfall.io, Nostr relays, STUN servers are all blocked. Never let a test depend on them.
- Playwright: use the preinstalled Chromium (`PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers` is already set; `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`). Do not run `playwright install`. Pin `@playwright/test` to the version matching the installed browser build (Chromium 1243 ↔ Playwright 1.63.x — check `npx playwright --version` and keep them aligned).
- Scryfall in e2e: intercept with `page.route` / `context.route` and serve fixtures from `e2e/fixtures/scryfall/`. Unit tests mock `fetch`.
- Rooms in e2e: run a **local Nostr relay** (`e2e/servers/nostr-relay.mjs`, minimal NIP-01 over `ws`, started by Playwright `webServer`) and point the app at it through the relay-override setting (set via `addInitScript` on localStorage). Real Trystero + real WebRTC between Chromium contexts on localhost (host candidates; no STUN needed). If WebRTC proves impossible in this sandbox, document it in PROGRESS.md and fall back to an alternative transport implementation behind the same interface — never fake the protocol layer itself.
- GitHub: don't push or call the GitHub API — the orchestrator handles remotes, Pages and releases.

## Testing rules

- **Every feature row and every case** in your phase gets tests: unit tests for logic, Playwright e2e for every user-visible flow — happy paths, edge cases (limits, empty states, invalid input, undo of each action, reload mid-flow, offline), on a phone viewport (Pixel 7 / iPhone 14 profile) and desktop/tablet where layout differs.
- Core gets property tests (fast-check) for invariants listed in the spec's Testing table.
- Tests must be deterministic: no arbitrary sleeps; wait on state/testids. Use `data-testid` on interactive and asserted elements (`seat-<n>-life`, `seat-<n>-plus`, …); keep test ids stable across phases.
- Run the **whole** suite (all earlier phases), not just your new tests. Fix regressions you cause. Don't delete or weaken earlier tests unless the spec changed; note it in PROGRESS.md if you do.
- E2E runs against the production build (`vite preview`, base `/mtg-score/`), with the service worker enabled.

## Code conventions

- Events follow `docs/SPEC.md` → Game state model. State is always derived from the log; never store derived numbers separately.
- Respect `prefers-reduced-motion` and Calm mode for anything animated (from P4).
- Accessibility basics from day one: buttons are buttons, labelled controls, ≥ 44px tap targets.
- Keep components small; no `any`; no unused deps.

## Committing

One or more commits per phase on `main`, message prefix `P<n>: `, ending with:

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01CSd1EGQHNAx4ck4Nm3f2Tw
```

At the end of your phase append a section to `docs/PROGRESS.md` (see the template there).
