# Riftbound Trainer verification map

This directory is the maintained source for verifying user-facing behavior of Riftbound Trainer. Scope split:

- **Table/rules (this map, feature recipes below):** `/practice` matches, cards, rules, real-play proofs (`tests/e2e/real-play/`).
- **UI/site and overlays:** [ui-overlays.md](./ui-overlays.md) (Setup, Trash/piles, Menu/Log/Help, decisions, preview/zoom, toasts/Confirm play, result, concede/leave) and [ui-site.md](./ui-site.md) (routes, states, viewports, themes, guest/logged).
- **Online multiplayer:** `.claude/skills/verify-online/` and `docs/feature-map-online.md`.
- **Gameplay feature map:** `docs/feature-map.md`; **UI/site map:** `docs/feature-map-ui.md`.

## Baseline preconditions

- Launch with `.claude/skills/verify-riftbound/scripts/launch.sh`; the app is then at `http://localhost:3110` (or `VERIFY_PORT`).
- Run `.claude/skills/verify-riftbound/scripts/doctor.sh` and require exit code 0.
- Use the deck `azir` (`scripts/play/decks/azir.json`), seed `1` and the bot level `facil`: the opening hand is `Azir - Ascendant`, `Sacred Shears`, `Block`, `Doran's Shield`, `Clockwork Keeper`, `Brutalizer`.
- **`p1=local-verify` drift fixed:** a clean browser has no `local-verify` draft, so a hand-typed URL with `&p1=local-verify` fails with `Unknown deck "local-verify"`. Use `startMatch`/`pnpm play` (they seed `localStorage.riftbound.localDecks` before navigating) or omit `p1` to use the starter deck; never paste `p1=local-verify` into a fresh browser without seeding it.
- Set `E2E_BASE_URL=http://localhost:3110` for `pnpm play` and Playwright.
- Overlay/UI matrix: `tests/e2e/support/overlay-matrix.ts` + `tests/e2e/support/overlay-fixtures.ts`; run `pnpm exec playwright test tests/e2e/overlay-matrix-practice.spec.ts tests/e2e/overlay-matrix-routes.spec.ts` (desktop measures 1440×900, mobile project measures 390×844/360×740/844×390 with coarse pointer, dark/light).
- Never drive an instance that was not started by this verification run, and never use `/dev/table` or `?scenario=`.

## Driving conventions

- Start every recipe from a fresh match (`startMatch` / `pnpm play`); each run gets a clean browser profile.
- Prefer ARIA roles and accessible names over CSS selectors or DOM position.
- Run one match at a time per run and one worker (`--workers=1`): parallel runs make timings differ.
- The phone layout (`--viewport 390x844`, Playwright project `mobile`) has different buttons for the same action; the driver handles both.
- Do not remove proof artifacts during cleanup.

## Proof and skip reporting

- Capture the action and the resulting state: the value read from the screen before and after, and a screenshot of each.
- UI proof includes the CLI log or Playwright annotations, `proof.png`, and the video or trace.
- Compare against the printed card image for card bugs.
- Record the feature ID and the seed with every artifact.
- Report an unreachable path with the attempted step and the unmet precondition; do not report a skipped path as verified through a different one.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with <harness>`, `Gotchas`.

## Features

- [Start a match](./start-match.md) covers opening a seeded practice match with a deck and keeping the hand.
- [UI overlays and board sheets](./ui-overlays.md) covers the deterministic overlay matrix: Setup, Trash/piles, Menu/Log/Help, decision panels (assign damage, distribute, chooseObjects, orderItems), preview/zoom, action bar/toasts, result and concede/leave.
- [UI site and route matrix](./ui-site.md) covers every site route in 4 viewports and dark/light, guest/logged recipes, states (loading/empty/error/disabled), and what remains manual/visual.
- [Board card keyboard preview](./board-keyboard.md) covers Tab reaching a `View <card>` control for the Legend, an exhausted unit and an attached gear tag, Enter/Space opening the large preview and Esc returning focus without scrolling the board.
- [Gear adds Might](./gear-might.md) covers playing Gear from the hand, equipping it and reading the unit's Might.
- [Attached gear preview](./attached-gear-preview.md) covers clicking, tapping or long-pressing an attached gear tag to read its large preview without triggering Move.
- [Equipment hit target and battlefield Abilities](./equipment-hit-1291.md) covers the unit centre reaching Move/Choose/Abilities with 1–3 attached Equipment, the labels still opening their previews with a 44px touch target, and `Abilities of <card>` on an exhausted battlefield unit.
- [Hidden](./hidden.md) covers hiding a Hidden card at a controlled battlefield and playing it from Facedown on a later turn.
- [Kato the Arm](./kato-the-arm.md) covers Kato playing without a Weaponmaster prompt and granting only Deflect and +Might on a move.
