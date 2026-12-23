---
name: verify-riftbound
description: "Drive the Riftbound Trainer web app (Next.js /practice match against the bot) the way a player does and prove card/rule/UI behavior with screenshots, video and trace; includes the deterministic overlay/site matrix helper. Use when a change touches the simulator UI, a card or rule, a modal/pile viewer/sheet, a site route, or when a bug report needs a real-play reproduction (no /dev/table, no injected state)."
---

# Verify Riftbound Trainer

Surface: the browser table at `/practice` (also reached from `/play`) plus the site routes and board overlays. A match
is started with a fixed deck and seed (the driver seeds `localStorage.riftbound.localDecks` with `p1=local-verify`
before navigating; a hand-typed URL with `&p1=local-verify` in a clean browser fails with `Unknown deck "local-verify"`
— use `pnpm play`/`startMatch` or omit `p1` for the starter deck), the opening hand comes from the seed, and every
action is a click on the real UI. Never use `/dev/table`, `?scenario=` or injected state for card/rule bugs: they hide
exactly the bugs this skill exists to catch.

All commands run from the repo root. Evidence goes to `out/verify/evidence/` (git-ignored, survives cleanup).

## Launch

```bash
.claude/skills/verify-riftbound/scripts/launch.sh            # builds if .next is missing; add --rebuild after code changes
```

Starts `NEXT_PUBLIC_E2E=1 pnpm start --port 3110` (the production build, like CI), writes `out/verify/server.pid`, and
returns only when `/practice?seed=1&vs=bot` answers 200. Needs `pnpm install` and Playwright's Chromium
(`pnpm exec playwright install chromium`). No database is required for `/practice`. Another port: `VERIFY_PORT=3120`.
Two instances can run side by side on different ports; the matches live in each browser's own storage.

## Doctor

```bash
.claude/skills/verify-riftbound/scripts/doctor.sh
```

Read-only. Checks the pid is ours and alive, the port is owned by it, the build exists and is not older than `src/`,
`/practice` answers, the deck file and Chromium exist. Exit 0 = worth driving. Run it first whenever a step misbehaves;
a stale build is the usual cause ("the fix isn't there"): relaunch with `--rebuild`.

## Drive

Two entry points share one driver, `scripts/play/driver.ts` (the E2E specs in `tests/e2e/real-play/` use it too):

1. **CLI** (ad hoc proof, workers, bug repro):
   ```bash
   E2E_BASE_URL=http://localhost:3110 pnpm play --deck azir --seed 1 \
     --steps "play:Clockwork Keeper,no,end,play:Doran's Shield,equip" --out out/verify/evidence/gear
   ```
   Steps: `play:<card>` `yes` `no` `equip` `end` `pass` `focus` `move:<unit>><battlefield>` `hide:<card>` `facedown:<card>` `target:<name>`
   `pay:<card>` `snapshot[:<file>]`. After every step the log shows the turn, `seq` and the cards in Your Base. It writes
   `proof.png`, `snapshot.json` and a video; exit code 1 if a step fails (final state is still captured).
   `--viewport 390x844` for the phone layout. Decks live in `scripts/play/decks/<name>.json` (Azir: calm/order gear deck).
2. **Playwright specs** (assertions + trace/video/screenshots, run in CI):
   ```bash
   E2E_BASE_URL=http://localhost:3110 pnpm exec playwright test tests/e2e/real-play/ --workers=1
   ```
   A real-play spec that only makes sense on desktop declares it in the name (`<name>.desktop.spec.ts`):
   the `mobile` project ignores `*.desktop.spec.ts` and it runs only on `desktop` (#1395).

Stable handles (accessible names, no coordinates): hand cards `Select <Name>, <type>, cost N, …` inside the list
`Cards in your hand`; `Confirm play`; `Auto pay for <Name>` (desktop) / `Confirm play` (phone) for a spell; `Hide card`;
`Move <Unit>` then `Move here: <Battlefield>`; `Pass Focus`; `Equip`; Base region `Your Base`; Facedown region
`Facedown Zone at …`; test ids `chain-action` (End Turn / Pass / Resolve), `decision`, `match-table` (`data-seq`),
`match-header` (turn, score).

## Evidence

Proof = the user action AND the resulting on-screen value, from a real match:

- the CLI log (values read from the UI before/after: e.g. `Clockwork Keeper … 2 Might` → `… 2 Might, with Doran's Shield attached`),
  `proof.png` of the final state, the video;
- for Playwright specs: `test-results/<spec>/{video.webm,trace.zip,*.png}` and the `observed` annotations
  (`Clockwork Keeper Might before Equip: 2`), plus `match-state.json` (seed + observed values) on failure;
- compare the on-screen value with the **printed** card (the card image), not with what the engine says.
  Copy what you want to keep into `out/verify/evidence/<feature>/` before cleanup. A scenario that fails on a real bug is
  a finding, not a script problem: keep the red evidence and file an issue with the steps.

## Cleanup

```bash
.claude/skills/verify-riftbound/scripts/cleanup.sh
```

Stops only the pid `launch.sh` recorded (never by process name) and deletes the pid/port files. It does not touch
`out/verify/evidence/`, `out/play*/` or `test-results/`. Run it after every failed attempt too.

## UI overlays and site matrix

Deterministic, reusable checks for every overlay and site route (no PNG reading): `tests/e2e/support/overlay-matrix.ts`
(`auditOverlay`, `assertOverlay`, `clickCentre`, `OVERLAY_VIEWPORTS`, `OVERLAY_THEMES`) and
`tests/e2e/support/overlay-fixtures.ts` (real seeded flows: 5-card Trash, 12 combat damage, five-trigger orderItems).
Specs: `tests/e2e/overlay-matrix-practice.spec.ts` and `tests/e2e/overlay-matrix-routes.spec.ts`.

```bash
E2E_BASE_URL=http://localhost:3110 pnpm exec playwright test \
  tests/e2e/overlay-matrix-practice.spec.ts tests/e2e/overlay-matrix-routes.spec.ts \
  --project=desktop --project=mobile
```

What it proves per overlay: topmost over board chrome/score nodes 0–8 via `elementFromPoint`; close/primary actions
inside the modal and viewport, hit-testable and ≥44px; background inert or covered with focus trapped; zero
horizontal overflow; internal scroll with actions still in view; ARIA/role/aria-modal/labels; close/actions restore
the board (Confirm damage applies, orderItems reorders, Trash opens/closes, rematch changes seed). Routes are checked at
1440×900, 390×844, 360×740 and 844×390, dark and light, with guest state; guest/logged recipes and the state checklist
are in [features/ui-site.md](features/ui-site.md).

Run phone viewports on the `mobile` project (coarse pointer): the desktop project at 390px keeps desktop hover/touch CSS
(log card links, View card). Evidence: `OverlayAudit` JSON attachments (`cards-preview-*.json`), `setup-*.png`, and
Playwright traces on failure; keep manual/visual review for contrast, CLS, motion and the full 18-step `/tutorial`.

Coverage limits: online response modal (#992) and online decision modals (#1031) stay with `tests/e2e/online/` and
`verify-online`; logged-in/Free/Premium recipes use the local mock Supabase and Postgres (`login.spec.ts` /
`cosmetics-1019.spec.ts`), never production. The overlay/site matrix has no `test.fixme` remaining: Setup
(#1041), orderItems (#1050), `/cards` preview inert/scroll lock (#1068), result dialog ARIA (#1036), Trash in
landscape above the bot toast and the hot-seat Main Deck viewer (#1080/#1082) are active and green.

## Helpers

- `scripts/launch.sh`, `scripts/doctor.sh`, `scripts/cleanup.sh` (this skill), invoked as shown above.
- `pnpm play` (`scripts/play/cli.ts`) and `scripts/play/driver.ts` (`startMatch`, `playFromHand`, `payAndPlay`,
  `equipPopover`, `chooseTarget`, `answer`, `endTurn`, `observe`, `regionCards`, `mightOf`).
- `tests/e2e/support/overlay-matrix.ts` and `tests/e2e/support/overlay-fixtures.ts` (overlay/site matrix).
- Feature map: [features/README.md](features/README.md) (table/rules vs UI/site vs online), [features/ui-overlays.md](features/ui-overlays.md), [features/ui-site.md](features/ui-site.md), `docs/feature-map.md` and `docs/feature-map-ui.md`. Keep them honest with `/maintain-verification-skill`.
