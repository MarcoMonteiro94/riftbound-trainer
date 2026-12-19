# Riftbound Trainer online verification map

This directory is the maintained source for driving and verifying the online multiplayer surface (`/online`, `/online/room/<code>`, `/online/watch/<code>`) the way two real players and a spectator do. Read the index before driving, then follow the matching feature file. The versioned status table lives in [docs/feature-map-online.md](../../../../docs/feature-map-online.md).

## Baseline preconditions

- Repo root, Node 22+, `pnpm install` done, Playwright Chromium installed (`pnpm exec playwright install chromium`).
- Postgres local reachable at `DATABASE_URL` (default `postgresql://postgres:postgres@127.0.0.1:55422/postgres`, the Supabase local stack from `.env.example`). Migrations run on launch, or set `VERIFY_ONLINE_MIGRATE=0` when the database is already migrated.
- Launch the stack with `.claude/skills/verify-online/scripts/launch.sh` (add `--rebuild` after code changes). It starts the production Next build on `http://localhost:3120` (`VERIFY_ONLINE_NEXT_PORT`) and the online WebSocket server `src/server/online/main.ts` on `127.0.0.1:3001` (`VERIFY_ONLINE_WS_PORT`; another port rebuilds Next with `NEXT_PUBLIC_ONLINE_WS_URL`) with `ONLINE_STORE=postgres`, then waits for `/health` and `/online` to answer 200. State goes to `out/verify/online/`.
- Run `.claude/skills/verify-online/scripts/doctor.sh` and require exit code 0 before driving.
- Timeout/grace features need short server timings: stop the stack, then relaunch with e.g. `VERIFY_ONLINE_ACTION_TIMEOUT_MS=2500 scripts/launch.sh` or `VERIFY_ONLINE_DISCONNECT_GRACE_MS=1500 scripts/launch.sh`. The driver reads the active config from `out/verify/online/instance.json`.
- Never drive an instance that was not started by this verification run. Never use `/dev/table`, `?scenario=`, or injected game state; the only sessionStorage use in the driver is the real seat token that the app itself stores for reconnect/resume.
- **Online board = bot board.** The online table reuses the same board functions/components as `/practice` against the bot (`Table`/`MatchTable`/`PlayTable`, cards, runes, piles, log, decisions); only the online chrome differs (remote seats/clocks/presence/rematch/Leave/Concede). When verifying a board behavior, compare it with the bot match; anything that does not apply to online will be removed later.
- **Spectator phase-1 requirement (19/12):** `/online/watch/<code>` is just watching the game, with access to both players' hands; hiding hands/decks from the spectator is not a requirement now (tracked in #957). Until #957 lands the old spectator projection still redacts hands: do not treat "no hands" as a pass criterion or file a duplicate issue. Player-vs-player hiding still holds (each seat never sees the other's hand/deck). The `spectator-watch` driver records the hand-area counts and verifies board/live/log/read-only/neutral labels; add the open-hands assertions when #957 lands.
- **Known limitation: saved decks are global (phase without login).** The `decks` table has no owner (`listSavedDecks` returns all), the local Postgres is shared and accounts are off, so everyone is `Guest` and sees every saved deck in `/decks`, `/play` and the online room selector. Confirmed in the friends test (19/12); not a bug this phase — user scoping comes with Supabase/auth. The `room-lobby` driver records `saved:*` `deckOptions`; do not fail or open a feature issue for that.

## Driving conventions

- Start every scenario from a fresh room (`seed=7`, both contexts create/join through the real hub, default starters Annie × Garen unless a scenario says otherwise). The driver opens fresh browser contexts per feature.
- Prefer accessible names and stable test ids (`online-lobby`, `online-ready`, `match-table`, `online-watch`, `spectator-table`, `game-result`, `online-priority-notice`, …) over coordinates or DOM position.
- Run one feature at a time with a single driver process: `pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature <id>` (or `--feature all`). `--list` prints the ids, `--headed` shows the browsers, `--base-url` points at another Next port.
- The phone scenario uses a 390×844 context with touch/mobile emulation; the online board and lobby are first-class on the phone.
- Clean up with `.claude/skills/verify-online/scripts/cleanup.sh` after every run, including failed attempts; it stops only the pids recorded by `launch.sh` (never by process name) and keeps the evidence.

## Proof and skip reporting

- Evidence per feature goes to `out/verify/evidence/<feature>/`: `report.json` (observations before/after each action), PNG screenshots, `trace-<context>.zip` and `video/*.webm`. The aggregate run is `out/verify/evidence/session.json`.
- Proof = the user action AND the resulting on-screen value, e.g. `Traveling Merchant` in `Your Base` and `Ana's Base` plus both `turn-log`s, `data-seq` before/after, the `Waiting for Ana` priority notice, the requested deck/seed in `match-source`.
- A scenario that fails because of a real bug is a finding: keep the red evidence, quote the observed and expected values, and file a small issue with the E2E acceptance criterion. Do not report a skipped path as verified through another path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with verify-online`, `Gotchas`.

## Features

- [Hub entry](./hub-entry.md) covers the online hub: name, seed validation, create room, join by code/link, invalid codes, unknown/full rooms, copy invite.
- [Room lobby](./room-lobby.md) covers room code/invite, seats and presence, deck choice updates, Ready/Cancel ready, and the transition into interactive setup.
- [Quick match](./quick-match.md) covers the queue waiting/cancel states, pairing two contexts into one room, and a third player staying out.
- [Match play](./match-play.md) covers interactive setup, hidden opponent hand, playing a card from hand, priority/chain decisions and a Showdown with Focus.
- [Action timers](./action-timers.md) covers the visible seat clock and the server applying a legal timeout intent when nobody acts.
- [Reconnect](./reconnect.md) covers a seat disappearing inside the disconnect grace, the presence banner, resuming by its token and continuing the match.
- [Grace timeout](./grace-timeout.md) covers a disconnected seat whose grace expires and concedes to the present player.
- [Concede, leave and rematch](./concede-leave-rematch.md) covers keyboard/header concede wording, both seats' result, one-vote wait vs two-vote rematch with a fresh seed, and Leave room clearing the token.
- [Practice room Undo/Redo](./practice-undo.md) covers the hub Practice option, desktop/mobile Undo/Redo, spectator sync, reconnect with the redo stack, no hidden leak and normal rooms without Undo.
- [Spectator watch](./spectator-watch.md) covers `/online/watch/<code>` from the hub entry and lobby status through live board/card/log updates, neutral names, no action controls and the phase-1 open-hands requirement (#957).
- [Mobile 390x844](./mobile-390x844.md) covers the hub, lobby, setup, table, hand play and result on a phone viewport with overflow and touch-target measurements.
