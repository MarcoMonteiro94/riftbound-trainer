# Riftbound Trainer verification map

This directory is the maintained source for verifying user-facing behavior of the Riftbound Trainer practice table. Read the index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch with `.claude/skills/verify-riftbound/scripts/launch.sh`; the app is then at `http://localhost:3110` (or `VERIFY_PORT`).
- Run `.claude/skills/verify-riftbound/scripts/doctor.sh` and require exit code 0.
- Use the deck `azir` (`scripts/play/decks/azir.json`), seed `1` and the bot level `facil`: the opening hand is `Azir - Ascendant`, `Sacred Shears`, `Block`, `Doran's Shield`, `Clockwork Keeper`, `Brutalizer`.
- Set `E2E_BASE_URL=http://localhost:3110` for `pnpm play` and Playwright.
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
- [Board card keyboard preview](./board-keyboard.md) covers Tab reaching a `View <card>` control for the Legend, an exhausted unit and an attached gear tag, Enter/Space opening the large preview and Esc returning focus without scrolling the board.
- [Gear adds Might](./gear-might.md) covers playing Gear from the hand, equipping it and reading the unit's Might.
- [Attached gear preview](./attached-gear-preview.md) covers clicking, tapping or long-pressing an attached gear tag to read its large preview without triggering Move.
- [Hidden](./hidden.md) covers hiding a Hidden card at a controlled battlefield and playing it from Facedown on a later turn.
- [Kato the Arm](./kato-the-arm.md) covers Kato playing without a Weaponmaster prompt and granting only Deflect and +Might on a move.
