# Commander Life Counter PWA — Build Plan

2026-12-07 · @Menno Fesevur

## Product summary and principles

A Commander life counter PWA that does everything the existing apps do, works on every platform without installing anything, lets each player join a game from their own phone via a room number, and never gets the numbers wrong.

**Pitch:** open the link, everyone's in, the numbers are always right, and it shows on the TV.

**Non-negotiables**

- **No accounts, no backend database.** Games, players, decks and stats live on the device (IndexedDB). Sharing happens peer-to-peer or by export/import.
- **Room by number.** One device creates a room and shows a 6-digit room number plus a QR code. Others join from their phone or a TV browser.
- **Two equal modes****.** Every player on their own phone with one host, or one shared tablet in the middle of the table. Both are complete experiences; the shared mode also works with no network.
- **Offline-first.** After the first load the app works fully offline, including cached commander art.
- **Rules-correct.** Every change is an event in a log. Life, commander damage and knockouts are calculated from that log, never stored separately, so they can't drift apart.
- **Built for the table.** Big tap targets, seats that face their player, legible from across the table, kind to battery during a 3-hour game.
- **Feels alive.** Animations for damage, low life, defeat and victory that make the app fun without slowing input.

## Feature scope

The scope is everything the main apps (Lifetap, Lotus, Moxtopper, Carbon, Playgroup, Pod Pips, Mutility, Dragon Counter) offer, plus differentiators those apps lack. **Parity** means other apps already have it, **New** means it's a differentiator. The phase numbers match the build phases below.

| Area | Feature | Type | Phase |
|---|---|---|---|
| Life | Tap ±1, hold ±10 (repeat), swipe or scroll to change, custom starting life (20/30/40/any) | Parity | P1 |
| Life | Pending change bubble ("-7") that commits after a short pause | Parity | P1 |
| Table | 1 to 8 players, preset layouts, seats rotate to face their player | Parity | P1 |
| Table | Drag seats around a table shape; free rotation per seat | New | P1 |
| Table | Player names, colours, saved friends roster | Parity | P1 |
| Table | Screen stays on (Wake Lock), dark/OLED theme, fullscreen | Parity | P1 |
| Safety | Crash-safe state, undo, full editable history log | Parity | P1 |
| Commander | Commander damage per opponent, partners/backgrounds tracked separately, auto-subtracts life | Parity | P2 |
| Commander | Commander tax per commander | Parity | P2 |
| Counters | Poison, energy, experience, rad, tickets, storm, mana pool, custom counters | Parity | P2 |
| Global | Monarch, Initiative, day/night, City's Blessing, speed as tokens that move between players | New (as tokens) | P2 |
| Rules | Automatic knockout check: 0 life, 21 from one commander, 10 poison, with confirm and undo | New | P2 |
| Rules | Table actions: "each opponent loses X", drain (caster gains total), lifelink, group damage | New | P2 |
| Rooms | Create room, 6-digit number + QR, join from own phone, live sync | Partly parity | P3 |
| Rooms | Player phone view: own life big, every opponent always visible, Actions sheet | New | P3 |
| Rooms | Turn passing from the active player's phone, turn number and timer, skip eliminated, extra turns | New | P3 |
| Rooms | Spectator mode after defeat | New | P3 |
| Rooms | Read-only TV/laptop display view, landscape | New | P3 |
| Rooms | Host handover when the host's phone dies | New | P3 |
| Feel | Damage/heal number animations, low-HP states, defeat and victory animations, board reflow | Partly parity | P4 |
| Feel | Cross-device moments: commander-damage slash, turn handoff marker, tile shatter on defeat | New | P4 |
| Feel | Sound effects (optional), vibration where supported | Parity | P4 |
| Tools | Dice d4 to d20, coin flip, high roll | Parity | P5 |
| Tools | Fair first-player picker (equal odds for any player count) | New | P5 |
| Tools | Chess clock with alarm per player | Parity | P5 |
| Tools | Notes per player and per game | New | P5 |
| Safety | Rewind to the start of any turn | New | P5 |
| Card data | Commander art from Scryfall as backgrounds, cached offline | Parity | P5 |
| Card data | Card search with oracle text and rulings | Parity | P5 |
| Rule zero | Declared bracket, Game Changer count, deck import, pod balance indicator | New | P6 |
| Stats | Game history, winner, KO order and cause, life graph | Parity | P7 |
| Stats | Pod stats with no accounts: win rate per player/deck, bracket calibration | New | P7 |
| Stats | Log a past game afterwards; export/import JSON; shareable recap image | Partly parity | P7 |
| Modes | Planechase, Archenemy, Treachery, Two-Headed Giant (team life), one-player mode | Parity | P8 |
| Modes | Mulligan tracking | Parity | P8 |
| Access | Screen reader labels, large-text mode, colour-blind safe palette, NL/EN | New (rare) | P9 |

## Tech stack

The stack is a static TypeScript PWA with no backend of your own. Trystero handles peer discovery, and everything else runs in the browser.

| Layer | Choice | Why |
|---|---|---|
| Language / build | TypeScript, Vite | Fast dev loop, static output, first-class PWA plugin |
| UI | React 19 (or Svelte 5 if you prefer) | Large ecosystem; the domain core is framework-free, so the UI layer can be swapped |
| Styling | Tailwind CSS + CSS custom properties for seat themes | Themes per player colour or art without runtime CSS-in-JS cost |
| Animation | Motion (framer-motion) for UI and layout/FLIP; one shared canvas overlay for particles | Layout animations handle board reflow; canvas keeps particle effects cheap |
| State | Zustand store fed by a pure event-log reducer | The reducer is testable on its own; the store only exposes the derived state |
| Persistence | IndexedDB via Dexie | Games, roster, decks, stats and the Scryfall cache survive reloads and crashes |
| PWA | vite-plugin-pwa (Workbox): precached app shell, runtime cache for Scryfall images | Works offline after first load; installable |
| P2P | Trystero over WebRTC data channels | Signalling over public Nostr relays (default) or MQTT/BitTorrent, with no server of your own. A self-hosted WebSocket relay option exists if public relays prove flaky |
| NAT traversal | Public STUN; a TURN fallback (Cloudflare or Metered free tier) | Some mobile networks block direct connections; without TURN those players can't join |
| Card data | Scryfall API (art crops, oracle text, rulings, `is:gamechanger`) | Free, complete, includes the Game Changers query |
| QR | A small QR encoder library; camera join via the native camera app opening the room URL | No in-app camera permission needed |
| Testing | Vitest + fast-check (property tests), Playwright (multi-context P2P tests) | Rules and sync are the risky parts and are fully automatable |
| Hosting | Cloudflare Pages (static) | Free, global, fast; the only thing deployed is static files |

The domain core (`/core`: events, reducer, rules, bracket logic) has no imports from React, Trystero or the browser. That keeps it unit-testable and lets you split it into OpenSpec changes per phase.

## Architecture

**Diagram — room architecture (host, guests, display, per-device core):**

- Signalling relays (Trystero over Nostr): used only to find each other; details encrypted with the room number. ("find peers once")
- STUN / TURN fallback: used when a network blocks a direct connection ("only if needed").
- Host device (room creator): gives every event its seq number; hands over if its phone dies.
- Guest phones (up to 7): send intents up, receive events down; show their intents as pending; keep a full copy of the log.
- TV or laptop display: read-only, landscape layout, receives events, plays the same animations.
- Inside every device (host, guests and display): Event log (reducer + rules, pure TypeScript core) · IndexedDB (games, roster, decks, stats) · Service worker (offline app shell, card art cache) ← cached ← Scryfall API (art, rulings, Game Changers).


The relays and TURN are used only to connect. After that, all game data goes directly between devices, and the host's sequence numbers keep every copy of the log identical. In single-device mode only the bottom band exists.

## Game state model

A game is an append-only list of events. Everything you see is calculated from it by a pure reducer. This fixes the commander-damage bug other apps have, and gives you undo, history, rewind, sync and stats from one design.

**Event shape**

```ts
type GameEvent = {
  id: string;        // ulid, unique across devices
  seq: number;       // assigned by the host, total order
  turn: number;      // turn number when it happened
  actor: SeatId;     // who pressed the button
  at: number;        // timestamp
  type: EventType;
  payload: unknown;
};
```

**Core event types**

- `game/created`, `seat/configured`, `game/started`: setup, starting life, seats, commanders
- `life/changed` with `{ seat, delta, source? }`: a manual change; batched from rapid taps into one event
- `cmdr/damage` with `{ target, fromSeat, commanderIdx, amount }`: also lowers life in the same event, so the two can never disagree
- `counter/changed` with `{ seat, counter, delta }`: poison, energy, tax, custom counters
- `table/action` with `{ kind: 'eachOpponent' | 'drain' | 'group', from, targets, amount }`: expands to the individual changes inside the reducer
- `token/moved`: Monarch, Initiative, day/night, City's Blessing
- `turn/passed`, `timer/*`
- `player/eliminated` with `{ seat, cause, by? }`, `player/revived`
- `event/reverted` with `{ eventId }`: undo, as a compensating event
- `game/ended`

**Rules engine**

The rules engine is a set of pure functions that run after every event and return suggestions, never automatic actions:

- Life at or below 0 suggests a knockout with cause `life`.
- 21 or more combat damage from one commander suggests cause `commander`. Partners are tracked separately, so 11 + 10 from two partners is not lethal.
- 10 or more poison suggests cause `poison`.
- Last player standing suggests `game/ended`.

A suggestion shows a 3-second confirm ("Eliminated? ✓ / Not yet") and starts the defeat animation on confirm. "Not yet" covers Platinum Angel and similar cards. A table setting can turn on auto-confirm.

**Undo and rewind**

- Undo appends `event/reverted` instead of deleting, so every device stays in the same order.
- Rewind to a turn reverts every event after that turn's first `turn/passed` in one batch.
- History shows the log in plain language ("Turn 6 · Anna's Krenko → Menno: 7 commander damage").

**Persistence**

The log is written to IndexedDB on every event. A snapshot is stored every 50 events so reloading a long game stays instant. Finished games keep the full log, which is what stats, the life graph and recap images are built from.

## P2P rooms

Rooms use a host-authoritative model over WebRTC. The room creator's device orders all events, every peer keeps a full copy of the log, and any peer can take over as host. No server stores anything.

**Creating and joining**

- The host taps Create room. The app picks a random 6-digit number and joins Trystero room `cmdr-<number>` with an app-specific `appId` and the number as `password`. The password encrypts the connection details that pass through the public relays.
- Before claiming the number, the host listens for about 1.5 seconds. If another host already announces itself in that room, it picks a new number.
- The host screen shows the number in large digits and a QR code for `https://<app>/r/123456`.
- A guest types the number or scans the QR with the phone's camera app, picks a free seat (or Display), and is in.
- The host can lock the room (no new joins) or remove a device.

**Messages** (all JSON over the data channel)

| Message | From → to | Purpose |
|---|---|---|
| `hello` | guest → host | Stable device id (localStorage), name, role: player or display, last seen `seq` |
| `snapshot` | host → guest | Full state plus log on first join, or only missing events on reconnect |
| `intent` | guest → host | "I want to do X", with a client id for matching the reply |
| `event` | host → all | The accepted event with its `seq`; everyone appends it |
| `reject` | host → guest | Intent refused (seat locked, stale, game over) |
| `heartbeat` | host → all | Every 2 seconds, carries `hostId`, `epoch` and latest `seq` |
| `host/claim` | new host → all | Takeover after the host goes quiet, with `epoch + 1` |

**Optimistic input**

A guest shows its own change instantly as pending. When the host's `event` comes back, the pending item is replaced by the confirmed one. If the order changed, the reducer just re-runs on the confirmed log plus remaining pending items. On a local network the round trip is under 50 ms, so nobody notices.

**Permissions**

- Trusted table: any device can change any seat, like passing a shared tablet around. Default when a shared screen runs the game.
- Own seat: a phone can only change its own seat, plus commander damage it deals or receives. Default in the player phone view.
- The host can always fix anything.

**Reconnect and host handover**

- When a phone wakes up (`visibilitychange`), it rejoins the room and sends its last `seq`. The host replies with only the missing events.
- If no heartbeat arrives for 6 seconds, the connected player device with the highest `seq` becomes host, breaking ties by lowest device id. It broadcasts `host/claim` with `epoch + 1`.
- Messages from an older epoch are ignored. If the old host comes back, it sees the higher epoch and rejoins as a guest.
- If the whole network drops, every device keeps working locally and shows Reconnecting. The host's log is the source of truth when they reconnect.

**Display view**

`/r/123456?display` joins as read-only and uses a landscape TV layout: all life totals large, turn number and timer, global tokens, and a ticker of the last few events. It runs the same animations as the phones.

## Player phone view

In room mode every player uses their own phone. Your own life is big in the middle, every opponent's life is always visible along the top, and you pass the turn yourself. The host phone is a player too, so nobody has to ask "what's your life?".

**Diagram — player phone view ("Your life big, everyone else always in view"), portrait phone, top to bottom:**

1. Opponent strip: a row of square tiles (Anna 14 · Bas 20 · Kim 1 — Kim's tile outlined/tinted red because critical). Every opponent's life in seat order; danger glow shows here too; tap a tile for their commander damage and counters.
2. Own life card (large rounded panel): small line "Menno · Krenko", bold line "Your turn · 1:42", huge life number "20", big "−" bottom-left and "+" bottom-right. Tap − or +, hold to repeat, or swipe up/down. Shakes on damage, glows green on healing.
3. Bottom row: "Next turn" button (wide, accent-tinted; lights up only on your turn; passes to the next seat with a 5 s undo) and "Actions" button (narrower; commander damage, drain, counters, tax, Monarch, dice, concede).


**Screen parts**

- **Opponent strip:** one tile per opponent in seating order, with name, life and a small piece of commander art. Danger levels and the active-turn glow show here too. Tapping a tile opens that player's details: commander damage taken from each player, poison, counters and tax.
- **Your life:** a big number with − and +, hold to repeat, swipe up or down, and a delta bubble while you tap. Commander damage you've taken shows as small chips under the number once it's above 0.
- **Next turn:** big and only active on your turn. Other players see whose turn it is and the turn timer instead.
- **Actions:** a sheet with deal commander damage, each opponent loses X, drain, counters, tax, Monarch/Initiative, dice and concede.
- Portrait is locked on phones. On a tablet in landscape the same screen also shows the full table.

**Turn flow**

- In the lobby, seats are ordered by dragging (matching where people sit) and the first player is chosen with the fair picker.
- The active player's phone shows Your turn, the turn number and a running timer.
- Next turn sends a `turn/passed` intent. The host confirms it, and the next player's phone plays the handoff animation (with a short vibration on Android).
- A 5-second Undo toast catches accidental taps.
- Eliminated players are skipped automatically. Extra turn in Actions keeps the turn with the same player and counts it as a new turn.
- The host can pass the turn for anyone, for example when a phone dies.

**Who changes what** (permission mode Own seat, the default in phone mode)

- **Your life, counters and tax:** only you.
- **Commander damage:** the attacker deals it from Actions. They pick one or more targets and an amount per target, and it all applies at once. The defender's phone plays the hit and shows Undo for 5 seconds; the defender can also correct it in their own detail view.
- **Table-wide effects** (each opponent loses X, drain): the player who casts them.
- **The host** can fix anything. Changes made on someone else's behalf are marked in the history ("changed by host").

**Animations across devices** (each phone plays them locally from the confirmed event, once per event)

| Moment | On your phone | On everyone else's phone |
|---|---|---|
| You lose life | Number flips down, screen shakes scaled to the amount, red edge flash | Your tile flashes red and counts down |
| You take commander damage | A slash in the attacker's colour with their commander art streaking across; vibration on Android | A small slash across your tile |
| You gain life | Green glow rising from the bottom | Your tile glows green |
| The turn passes to you | Your turn banner slides in, Next turn lights up, a glow runs around the screen edge | A glowing marker travels along the strip from the previous tile to yours |
| Your life gets low | Full-screen red vignette and heartbeat pulse, faster as it drops | Your tile pulses at the same danger level |
| You're defeated | Full-screen defeat sequence for the cause, then spectator mode | Your tile shatters or dissolves and the strip reflows |
| Someone wins | Winner: full-screen celebration. Others: "Anna wins on turn 9" banner | Then the game summary on every phone |

**Spectator mode**

After defeat your phone turns into a mini display: everyone's life large, whose turn it is, the event history and dice. You can stay involved without being able to change the game.

## Animations

Each seat has a danger level calculated from state, and animations play when the level changes. Low HP builds tension in steps. Defeat is a 1.5–2 second moment specific to how the player died, followed by the board reflowing for the survivors.

**Danger levels** (thresholds relative to starting life, so they work for 20 and 40; adjustable in settings)

| Level | Trigger (worst of these counts) | Effect on the seat |
|---|---|---|
| Normal | Above all thresholds | Commander art at full colour |
| Warning | Life ≤ 25% of start (10 at 40), commander damage ≥ 15 from one commander, poison ≥ 7 | Soft red inner vignette; slow pulse (about 1 per 1.5 s); the dangerous chip glows |
| Critical | Life ≤ 12.5% of start (5 at 40), commander damage ≥ 18, poison ≥ 9 | Stronger vignette; heartbeat pulse speeds up as life drops; art desaturates 40%; occasional ember particles; optional quiet heartbeat sound |
| Lethal pending | A rules check suggests elimination | Seat freezes with a pulsing confirm bar: "Eliminated? ✓ / Not yet" |

**Defeat animations** (by cause, from `player/eliminated.cause`)

| Cause | Animation |
|---|---|
| Life to 0 | Life number cracks, the art shatters into shards that fall and fade |
| 21 commander damage | A slash in the attacking player's colour across the seat, then the art splits; the killer's commander art flashes briefly |
| 10 poison | Green toxic wash spreads from the poison counter, the art dissolves into drifting particles |
| Concede / other | The art fades to grey with a short "left the table" label |

After the animation the seat collapses to a small grey tile (name, KO order, killed by) and the remaining seats grow to fill the space with a smooth layout animation. Undo plays the defeat backwards (the revive animation).

**Other moments**

- **Damage and healing:** the number flips; a floating delta bubble ("-7") follows rapid taps; damage shakes the seat, scaled to the amount; healing glows green.
- **Victory:** last player standing gets a 3-second celebration (art goes full screen, light burst, "wins on turn 9"), then the game summary appears.
- **Token moves:** the Monarch crown and Initiative marker fly from one seat to the other.

**Implementation rules**

- Animations trigger on events newer than the device's last animated `seq`. A snapshot from a reconnect jumps straight to the final state, so it never replays a whole game of defeats.
- Animate only `transform` and `opacity` on DOM elements. All particles use one shared full-screen canvas with at most 300 particles, and the canvas loop stops when nothing is moving.
- The heartbeat speed is a CSS custom property per seat, so no JavaScript runs each frame for it.
- `prefers-reduced-motion` and an in-app Calm mode turn off shake, particles and pulsing. Danger is then shown by colour, an icon and a text label, never colour alone.
- Sound is off by default. Vibration works on Android (`navigator.vibrate`); iOS Safari doesn't support it, so it falls back to nothing.
- Budget: 60 fps on a mid-range Android phone with 6 seats in critical state at once.

## Build phases

There are 10 phases. A playable single-device app exists after P2, and the multi-phone version with a host, the player phone view and turn passing arrives in P3. Each phase is sized to be one or a few OpenSpec changes for the AI Factory. The event log goes in from P1, so rooms in P3 slot in without rewrites.

- **P0 Foundations**
  - Vite + TS + React + Tailwind repo, ESLint/Prettier, Vitest, Playwright, CI on push, Cloudflare Pages preview per branch.
  - PWA shell: manifest, icons, offline precache, install prompt, Wake Lock helper.
  - Design tokens: seat colours, type scale tuned for reading across a table, dark theme.
  - OpenSpec project with the `/core` boundary written down.
  - Exit: an installable empty app that works offline on iOS and Android.
- **P1 Core counter**
  - Event log, reducer, IndexedDB persistence with snapshots.
  - Life input: tap, hold-repeat, swipe, delta bubble, batching of rapid taps.
  - 1–8 seats, preset layouts, per-seat rotation, drag-to-arrange table editor, names, colours, roster.
  - Undo and the history log.
  - Exit: a 4-player 40-life game survives a forced reload mid-game; undo works across 100 events.
- **P2 Commander rules**
  - Commander damage matrix with partners, auto life loss, commander tax.
  - Counters drawer (poison, energy, experience, rad, tickets, storm, mana, custom).
  - Global tokens: Monarch, Initiative, day/night, City's Blessing, speed.
  - Rules engine with knockout suggestions and confirm.
  - Table actions: each opponent loses X, drain, lifelink, group damage.
  - Exit: rules property tests pass; partner damage never counts as one commander.
- **P3 Rooms and player phone view**
  - Transport interface around Trystero; room create/join by number and QR; lobby with seat order and seat claiming.
  - Host sequencing, optimistic input, reconnect catch-up, host handover with epochs.
  - Player phone view: opponent strip, own life, Next turn, Actions sheet, player detail sheet.
  - Turn flow: turn number and timer, skip eliminated players, extra turns, host override, 5-second undo.
  - Own-seat permissions, attacker-dealt commander damage with defender undo, spectator mode, TV display view, lock and kick.
  - Exit: a full 4-phone game plus a TV view played to the end with turn passing, where one phone (including the host) is killed mid-game and no event is lost or doubled.
- **P4 Animations and feel**
  - Danger levels, low-HP vignette and heartbeat, damage/heal feedback.
  - Four defeat variants, revive on undo, board reflow, victory screen, token fly animations.
  - Cross-device moments: commander-damage slash, turn handoff marker, tile shatter, "wins" banner.
  - Particle canvas, Calm mode, reduced-motion support, sound and vibration toggles.
  - Exit: 60 fps with 6 critical seats on a mid-range Android phone; each animation plays exactly once per device, also after a reconnect.
- **P5 Table tools and card data**
  - Dice, coin, high roll, fair first-player picker, chess clock with alarm.
  - Rewind to a turn; notes per player and game.
  - Scryfall commander search, art backgrounds, offline image cache, card search with rulings.
  - Exit: commander art still shows in airplane mode for previously used commanders.
- **P6 Rule zero**
  - Bracket and Game Changer declaration in the lobby, saved per deck.
  - Decklist paste or Moxfield/Archidekt link import; Game Changer count via Scryfall `is:gamechanger`.
  - Toggles for mass land denial, extra turns and early combos; pod balance indicator; suggestions for which deck to swap.
  - Exit: a list with 2 Game Changers declared as Bracket 2 is flagged correctly.
- **P7 History and stats**
  - Game archive, life graph, KO order and causes.
  - Pod stats per player and deck, win rate by bracket gap, post-game "felt above its bracket?" vote and calibration.
  - Log a past game, JSON export/import and share over a room, recap image for sharing.
  - Exit: stats for 50 games load in under 500 ms; export then import gives identical stats on another device.
- **P8 Alternative modes**
  - Planechase (plane deck from Scryfall, planar die), Archenemy, Treachery (hidden roles over the room, with each phone showing its own role).
  - Two-Headed Giant team life, one-player mode, mulligan tracking.
  - Exit: each mode playable start to finish on one device and in a room.
- **P9 Polish and launch**
  - Accessibility pass (screen reader labels, focus order, contrast), NL/EN translation.
  - Lighthouse PWA/performance audit, battery test over a 3-hour game, onboarding tips, landing page, Fan Content Policy notice.
  - Exit: Lighthouse 95+ on all categories, and a real 3-hour pod night with no issues.

## Testing and quality

The rules and the sync logic are tested hardest, since bugs there are what make players drop an app. The UI is tested mainly through a few end-to-end flows and real games.

| Area | How | Gate |
|---|---|---|
| Reducer and rules | Vitest unit tests plus fast-check property tests: random event sequences must keep life = start − damage + healing, never double-count commander damage, and undo every event back to the start state | 100% branch coverage on `/core`, every PR |
| Undo / rewind | Properties: apply then revert gives the original state; rewind to turn N equals replaying events up to N | Every PR |
| Sync | Playwright with 4–6 browser contexts in one room; random intents, dropped messages, delayed delivery, killing the host | All devices end with the same log hash |
| Persistence | Kill the tab mid-game, reload, compare state; migrations tested between schema versions | Every PR |
| Animations | Visual snapshot tests for each danger level and defeat end state; a performance trace on a real mid-range Android | Per phase |
| Devices | Manual matrix: iPhone (Safari tab and installed PWA), Android Chrome, iPad, laptop + TV browser | Per release |
| Accessibility | axe-core in Playwright, a VoiceOver/TalkBack pass, reduced-motion check | P3 and P9 |
| Real use | Your own pod nights with a short feedback form after each game | From P2 onward |

The AI Factory reviewer agents can use the property test suite as a hard gate: a change that touches `/core` without passing it goes back to the builder.

## Risks and open decisions

**Risks**

| Risk | Impact | Mitigation |
|---|---|---|
| Public signalling relays are slow or down | Rooms fail to connect | Transport interface; Trystero strategies can be swapped (Nostr → MQTT → own WebSocket relay); single-device mode always works |
| Strict mobile networks block direct WebRTC | Some phones can't join | TURN fallback; clear "join via the shared screen instead" message |
| iOS PWA limits | Screen sleeps, no vibration, storage can be cleared after weeks unused | Wake Lock (test on an installed home-screen app), visual feedback instead of vibration, remind users to export, request persistent storage |
| Phones sleeping mid-game in room mode | Players drop out | Wake Lock, fast catch-up on wake, host handover |
| Rules edge cases (Platinum Angel, Phyrexian Unlife, commander damage from copies) | Wrong knockouts | Knockouts are suggestions with confirm; "Not yet" always available |
| Scope creep: 30+ features | Nothing ships | Hard phase gates; P2 is a usable release |
| Card art and Magic IP | Takedown or store problems | Follow the WotC Fan Content Policy and Scryfall API guidelines: keep it free, credit artists, show the required notice |
| Room number collisions | Two games in one room | 1,000,000 numbers, app-specific `appId`, and the host checks the room is empty before claiming |

**Open decisions**

- React or Svelte for the UI layer
- Default signalling strategy: Nostr (zero infrastructure) or a self-hosted WebSocket relay from day one
- TURN provider, or launch without TURN and measure join failures first
- Commander damage entry: attacker only, or also the defender as an equal first-class flow
- App name and domain
- Whether to keep it free and non-commercial (simplest under the Fan Content Policy) or add an optional tip/support option
- Languages at launch: NL + EN, or EN only
