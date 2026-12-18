# Tryndamere - Wrathful: Ganking

Tryndamere - Wrathful prints [Ganking] ("I can move from battlefield to battlefield"): a unit with Ganking can Standard Move from one battlefield to another, not only back to its controller's Base.

## Sub-features

- `ganking-keyword` shows `Ganking` in the unit label on the table (printed keyword in the script).
- `ganking-move` offers a second battlefield as a `Move here: <Battlefield>` destination when the ready unit is at a battlefield.
- `ganking-moved` accepts the battlefield-to-battlefield Move, leaving the unit exhausted at the new battlefield.

## How to get to it (user POV)

- Play Tryndamere - Wrathful from the hand; next turn select `Move <Tryndamere>` and pick `Move here: <Battlefield>`; on the following turn select `Move <Tryndamere>` again from that battlefield and pick the other battlefield.

## Driving it with Playwright (`scripts/play/driver.ts`)

Preconditions:

- Deck `tryndamere`, seed `1`: Tryndamere - Wrathful is in the opening hand; the bot starts on turn 2.

- **Spec.** `pnpm build && E2E_BASE_URL=http://localhost:3110 pnpm exec playwright test tests/e2e/real-play/tryndamere-ganking.spec.ts --workers=1`. It plays 3 turns, plays Tryndamere - Wrathful on turn 4, moves it to Altar to Unity on turn 5, and on turn 6 checks that `Move here: Trifarian War Camp` is offered and moves it there.
- **Proof.** The spec records the label `Tryndamere - Wrathful, unit, cost 7, 8 Might, …, Ganking`, the destinations from Altar to Unity, and the card at Trifarian War Camp after the Move, plus screenshots `1-tryndamere-at-altar`, `2-ganking-destinations`, `3-tryndamere-moved-to-trifarian-war-camp`, video and trace.

## Gotchas

- Units enter Your Base exhausted; wait a turn before the first Move, and another turn between Moves.
- After moving to Altar to Unity, click `Pass Focus` to settle the Showdown before ending the turn.
- Moving to an enemy-occupied battlefield starts a Showdown; the proof stops right after the Move is accepted, with the card at the destination.
