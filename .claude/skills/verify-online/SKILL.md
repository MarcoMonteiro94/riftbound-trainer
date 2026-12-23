---
name: verify-online
description: "Drive Riftbound Trainer's online multiplayer web app (Next.js /online, room, table and /online/watch with two player browser contexts plus a spectator, local Postgres and the online WebSocket server) the way players do and prove behavior with screenshots, video, trace and a JSON report. Use when a change or bug touches online rooms/lobby/Quick match/table/timers/reconnect/grace/concede/leave/rematch/spectator or the mobile online layout, or when a bug report needs a real two-browser reproduction (no /dev/table, no injected state)."
---

# Verify online

Surface: the browser online multiplayer at `/online`, `/online/room/<code>` and `/online/watch/<code>`. Two real browser
contexts are two players (create/join by code or link, choose decks, Ready, play from the hand, concede, rematch) and a
third context is the spectator. The stack runs the production Next build and the real online WebSocket server
(`src/server/online/main.ts`) on top of local Postgres. Never use `/dev/table`, `?scenario=` or injected game state:
every action is a real UI click, and the only storage the driver touches is the seat token the app itself stores for
reconnect.

All commands run from the repo root. Evidence goes to `out/verify/evidence/` (git-ignored, survives cleanup).

## Launch

```bash
.claude/skills/verify-online/scripts/launch.sh            # builds if .next is missing; add --rebuild after code changes
```

Requires Node 22+, `pnpm install`, Playwright Chromium (`pnpm exec playwright install chromium`) and local Postgres at
`DATABASE_URL` (defaults to `postgresql://postgres:postgres@127.0.0.1:55422/postgres`, the Supabase local stack in
`.env.example`). The script applies `pnpm db:migrate` (set `VERIFY_ONLINE_MIGRATE=0` to skip), starts
`NEXT_PUBLIC_E2E=1 pnpm start --port 3120` and `ONLINE_STORE=postgres pnpm exec tsx src/server/online/main.ts` on
`127.0.0.1:3001`, waits until `/health` and `/online` answer 200, and writes pids/logs/config to `out/verify/online/`
(`instance.json` carries the active ports and timeout config). Env overrides:
`VERIFY_ONLINE_NEXT_PORT` (3120), `VERIFY_ONLINE_WS_PORT` (3001; a non-3001 port rebuilds the Next build with
`NEXT_PUBLIC_ONLINE_WS_URL`), `VERIFY_ONLINE_ACTION_TIMEOUT_MS` (300000), `VERIFY_ONLINE_DISCONNECT_GRACE_MS`
(30000), `ONLINE_STORE`, `DATABASE_URL`. Timeout/grace features need short timings; stop the stack first and relaunch, e.g.
`VERIFY_ONLINE_ACTION_TIMEOUT_MS=2500 scripts/launch.sh` or `VERIFY_ONLINE_DISCONNECT_GRACE_MS=1500 scripts/launch.sh`.

## Doctor

```bash
.claude/skills/verify-online/scripts/doctor.sh
```

Read-only. Checks both pids are alive and own their ports (`ss` process tree, not by name), `.next/BUILD_ID` exists and is
not older than `src/`, `/health` and `/online` answer 200, Postgres answers with `online_rooms` when the store is
postgres, and Chromium is installed. Exit 0 = worth driving. Run it first whenever a step misbehaves; a stale build is the
usual cause ("the fix isn't there"): relaunch with `--rebuild`.

## Drive

One driver serves ad hoc proof, workers and bug reports; the definitions live in
`.claude/skills/verify-online/scripts/driver.ts` (TypeScript, `tsx`, Playwright library, no `@playwright/test` spec
runner needed):

```bash
pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --list
pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature hub-entry
pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature match-play,spectator-watch --headed
```

Features: `hub-entry`, `room-lobby`, `quick-match`, `match-play`, `action-timers`, `reconnect`, `grace-timeout`,
`concede-leave-rematch`, `spectator-watch`, `mobile-390x844` (or `--feature all`). Flags: `--base-url` (another Next
port), `--headed`, `--out` is fixed to `out/verify/evidence/`. Each feature opens fresh contexts (desktop 1440×900 unless
it says otherwise), starts from a fresh room at seed 7, and reads its timeout/grace config from
`out/verify/online/instance.json`. The timeout/grace scenarios need the matching short-timing launch described above.
Run one feature at a time; the stack is a single shared server on port 3001.

Stable handles (accessible names/test ids, no coordinates): friend table (`/online?view=room`, or `/online?seed=N`)
`play-go` (Create a room), `online-practice` (phone: `online-practice-toggle`), `room-code-input`, `room-join`,
`room-watch` (phone: the "I have a code" window with `room-join-sheet`/`room-watch-sheet`), `join-error`; table search
`play-go`, `queue-status`, `queue-cancel`, `match-found-enter`; room `online-lobby` (`data-seed`, `data-practice`),
`online-room-code`, `online-seat-p1`/`p2`, `deck-change` → `deck-tile-<id>`, `room-use-here`, `play-notice`,
`online-ready`, `online-unready`, `online-lobby-status`, `online-copy-invite`, `online-leave`;
table `match-table` (`data-seat`, `data-seq`), `match-source`, `board-rail` (`Board undo`/`Board redo` em sala practice), `match-header` (`match-menu-toggle` on phones),
`battlefield-pick`, `turn-order-pick` (`Go second`), `mulligan` (`Keep hand`), `ready-to-start` (`Start game`),
`decision`, `chain-action`, `chain-state`, `battlefield-prompt-focus`, `online-priority-notice` (`data-status`,
`data-holder`, `online-priority-title`/`-detail`/`-hint`), `turn-log`, `presence-notice`, `game-result`, `online-rematch`,
`online-leave`; watch `online-watch` (`data-seq`), `online-watch-lobby`, `watch-lobby-status`, `spectator-table`,
`spectator-player-p1`/`p2`. Hand cards are buttons `Select <Name>, <type>, cost N, …` inside the list
`Cards in your hand`; play with `Play here: …`/`Confirm play` or `Auto pay for <Name>`; concede via header `Concede` →
`Concede game`.

## Evidence

Proof = the user action AND the resulting on-screen value, from real players:

- per feature, `out/verify/evidence/<feature>/report.json` (step-by-step observations), PNG screenshots,
  `trace-<context>.zip` traces and `video/*.webm`; the aggregate run is `out/verify/evidence/session.json`;
- the shared online E2E specs `tests/e2e/online/*.spec.ts` run in CI against the same fixture (desktop project, fixed
  seed/decks, frame redaction scans); use `E2E_ONLINE=1 pnpm exec playwright test tests/e2e/online --project=online` when
  a change needs the spec assertions;
- a scenario that fails on a real bug is a finding, not a script problem: keep the red evidence and file an issue with
  the steps, expected vs observed values and the E2E acceptance criterion. The versioned report of the live verification
  session is `docs/verify-online-report.md`.

## Cleanup

```bash
.claude/skills/verify-online/scripts/cleanup.sh
```

Stops only the pids `launch.sh` recorded (tree from the recorded pid, never by process name) and deletes the pid/config
files. It does not touch `out/verify/evidence/`, `out/play*/` or `test-results/`. Run it after every failed attempt too,
and after a short-timing scenario before relaunching with the default profile.

## Helpers

- `scripts/launch.sh`, `scripts/doctor.sh`, `scripts/cleanup.sh` (this skill), invoked as shown above.
- `scripts/driver.ts` exports the feature list and selection parser; the exported helpers inside (create/join room, lobby
  ready, interactive setup, play-card, header menu, session token, overflow/target metrics) are the ones the scenarios
  use, so a new bug-repro feature adds one scenario function and one entry in `SCENARIOS`.
- Feature map: [features/README.md](features/README.md) and the status table [docs/feature-map-online.md](../../../../docs/feature-map-online.md).
  Keep them honest with `/maintain-verification-skill`.

## Flow harness battery (#933)

Reusable auto-play for real online flows, without injected state: `pnpm online:flow`
(`scripts/online-flow/cli.ts` + `core.ts` + `driver.ts`) drives Quick match and/or room by code with
two player contexts (desktop and mobile 390×844) plus an optional spectator, picks legal actions
deterministically from `--seed`, and measures each click's progress from **turn / `data-seq` / turn
log / DOM**. It fails explicitly (`no-progress`, `overlay-blocked`, `click-failed`, `dead-end`,
`lobby-stalled`, `setup-stalled`, `spectator-stalled`, `console-error`, `ws-error`) with URL, seq,
step, action, visible dialogs, `hang-<role>.png`, `trace-<role>.zip`, `server.log` and
`flow-<flow>-<run>.log`; the summary reports completed matches, duration and p50/p95 latencies.

```bash
# app already running (production build); battery of 2 flows with spectator
pnpm build && pnpm start --port 3100
pnpm online:flow --flows quick,code --runs 1 --spectator

# point a built app/tunnel at a private in-memory server on an alternative port
E2E_BASE_URL=https://my-tunnel.example pnpm online:flow --port 3101 --flows quick,code --runs 3
```

Options/env: `--base-url`/`E2E_BASE_URL` (default `http://localhost:3100`), `--ws-url`/`ONLINE_WS_URL`
(reuse an existing server), `--port`/`ONLINE_PORT`/`ONLINE_E2E_PORT` (own fixture port, default 3001;
`ONLINE_STORE=memory|postgres`), `--flows quick,code`, `--runs N` (roles alternate desktop/mobile),
`--seed 7`, `--max-actions 60` (then concede; a natural finish stops earlier), `--mode greedy|random`,
`--action-timeout-ms 8000`, `--stall-timeout-ms 15000`, `--out`, `--headed`, `--fail-fast`. The CLI
starts its own fixture and injects its WebSocket URL at runtime (`window.__RIFTBOUND_ONLINE_WS_URL__`,
honored by `src/app/online/online-session.ts`), so destructive batteries can run on `--port 3101`
without touching the shared tunnel; room-by-code gets `?seed=`, Quick match uses the server-drawn
room seed (the action picker is still seeded) and starts automatically.

The short deterministic CI version is `tests/e2e/online/flow-harness.spec.ts`, part of the existing
`pnpm test:e2e:online` (`checks` job): Quick match desktop × mobile + room by code mobile × desktop
with spectator, seed 7, starters, 6 gameplay actions then concede, ~15 s total. Run just it with
`E2E_ONLINE=1 pnpm exec playwright test tests/e2e/online/flow-harness.spec.ts --project=online`.
The spec attaches the report and screenshots; failures keep `report.json`, logs, screenshots and
traces under `test-results/`.
