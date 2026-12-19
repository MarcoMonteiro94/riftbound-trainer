# Hextech Gauntlets draws on conquering with 3+ excess damage

A unit equipped with Hextech Gauntlets conquers after assigning 3 or more excess damage and its controller draws 1 (hand +1 and a new `You drew …` log line). Conquering with less than 3 excess damage draws nothing.

## Sub-features

- `hextech-equip` plays Hextech Gauntlets from the hand and attaches it from its action menu on a later turn.
- `hextech-excess-draw` draws 1 when the equipped unit conquers with 3+ excess damage.
- `hextech-below-threshold` does not draw when the equipped unit conquers with fewer than 3 excess damage.

## How to get to it (user POV)

- Play Pouty Poro on turn 1, Hextech Gauntlets on turn 2; on turn 3 open the Gear's action menu in Your Base and choose `Equip` (Pouty Poro goes from 2 to 5 Might).
- Move Pouty Poro onto the bot's single defender at a battlefield and pass Focus; after combat it conquers and the printed trigger resolves.

## Driving it with Playwright (`scripts/play/driver.ts`)

Preconditions:

- Deck `hextech` (`scripts/play/decks/hextech.json`), bot level `facil`.
- Seed `47`: turn 3 has Daring Poro (2 Might) alone at Kinkou Temple, so 5 Might assigns 3 excess damage.
- Seed `31`: turn 3 has First Mate (3 Might) alone at Vilemaw's Lair, so 5 Might assigns 2 excess damage.

- **Spec.** `E2E_BASE_URL=http://localhost:3110 pnpm exec playwright test tests/e2e/real-play/hextech-gauntlets.spec.ts --workers=1` covers both seeds on desktop and mobile.
- **Values.** Seed 47: hand 5 → 6, `You drew …` log lines 1 → 2. Seed 31: hand stays 5 and log lines stay 1.
- **Proof.** Screenshots, video and trace come from the spec's `realPlayUse`; manual evidence lives in `out/verify/evidence/hextech-832/`.

## Gotchas

- Equip on a later turn needs the Gear's action menu in Your Base (`Select Hextech Gauntlets…` → `Equip`); the hand-play popover is gone after ending the turn.
- Vi's legend also triggers on 3+ excess damage (optional ready); the decision asks to order both triggers, then asks `Yes`/`No` for Vi. Decline it with `No`.
- Excess damage is the damage assigned beyond the defender's lethal: 5 Might into a 2-Might defender is 3 excess; into a 3-Might defender it is 2.
