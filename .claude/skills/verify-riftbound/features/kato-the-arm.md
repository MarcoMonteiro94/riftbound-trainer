# Kato the Arm

Kato the Arm prints only [Deflect]. Played from the hand with an unequipped Equipment in the Base,
it offers no Weaponmaster Equip prompt; after moving to a battlefield it gives another friendly
unit only Deflect and +Might equal to Kato's Might this turn.

## Sub-features

- `kato-play` plays Kato from the hand without the Weaponmaster decision.
- `kato-move` moves Kato to the battlefield holding Daring Poro.
- `kato-grant` shows Daring Poro with Deflect and 5 Might (2 printed + 3 from Kato), without Weaponmaster.

## How to get to it (user POV)

- With the `kato` deck and seed 8, play `Daring Poro` on turn 1 and `Nazuman Ntofo` on turn 2, then
  move `Daring Poro` to `Aspirant's Climb` and pass focus.
- On turn 3 play `Kato the Arm` to `Your Base` while `Nazuman Ntofo` is unequipped there.
- On turn 4 select `Move Kato the Arm` and `Move here: Aspirant's Climb`.

## Driving it with Playwright (`scripts/play/driver.ts`)

Preconditions:

- Deck `kato`, seed 8: opening hand has `Daring Poro`, `Kato the Arm`, `Nazuman Ntofo`, `Garen - Rugged` and `Back to Back`.

- **Spec.** `E2E_BASE_URL=http://localhost:3110 pnpm exec playwright test tests/e2e/real-play/kato-the-arm.spec.ts --workers=1`.
- **Values.** After turn 3 the decision reads `No decision pending.` and Kato's label has `Deflect 1`
  without `Weaponmaster`; after the move Daring Poro's label reads `5 Might` with `Deflect 1` and no
  `Weaponmaster`.
- **Proof.** Screenshots `1-kato-played-no-weaponmaster` and `2-poro-deflect-five-might`, video and
  trace in `test-results/`.

## Gotchas

- Playing `Nazuman Ntofo` opens its Equip offer; do not equip it, otherwise it is no longer an
  unequipped Equipment in the Base.
- Kato costs 4 Energy and 1 Body Power, leaving exactly 1 Rune on turn 3 to pay Nazuman Ntofo's
  Equip [1] prompt that the bug used to offer.
- Moving Daring Poro to the empty battlefield starts a Showdown: click `Pass Focus` so the
  battlefield is controlled before turn 3.
