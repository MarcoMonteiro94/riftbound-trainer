# Gear adds Might

A player plays an Equipment from the hand, equips it to a unit and the unit's Might on the table rises by the bonus printed on the Equipment (Doran's Shield: +1).

## Sub-features

- `gear-play` plays Gear from the hand straight into Your Base.
- `gear-equip` attaches it with the `Equip` prompt (one unit: no target pick).
- `gear-might` shows the unit's new Might in its label.

## How to get to it (user POV)

- Select a Gear card in the hand; it enters Your Base and the `Equip` prompt appears; choose `Equip`.
- Use `Equip` from the Gear's own action menu in Your Base on a later turn.

## Driving it with Playwright (`scripts/play/driver.ts`)

Preconditions:

- Deck `azir`, seed `1`: turn 1 hand has `Clockwork Keeper` (cost 2) and turn 2 has `Doran's Shield` (cost 1, prints +1 Might).

- **Unit.** Run `E2E_BASE_URL=http://localhost:3110 pnpm play --deck azir --seed 1 --steps "play:Clockwork Keeper,no,end,play:Doran's Shield,equip,snapshot:gear.png" --out out/verify/evidence/gear`. `no` declines the optional `Pay 2 Energy and 1 Calm Power` effect. Your Base shows `Clockwork Keeper, unit, cost 2, 2 Might, ready`.
- **Equip.** After `equip` the log line lists `Clockwork Keeper, unit, cost 2, N Might, ready, Tank, with Doran's Shield attached`. N must be 3 (printed +1). If it is 2 the Gear bug is reproduced.
- **Spec.** `E2E_BASE_URL=http://localhost:3110 pnpm exec playwright test tests/e2e/real-play/gear-might.spec.ts --workers=1`; it records `Might before Equip: 2` and `after Equip: N`.
- **Proof.** `out/verify/evidence/gear/gear.png` and `proof.png`, plus the spec's `test-results/…/video.webm` and `trace.zip`.

## Gotchas

- Gear enters the Base on a single click on `Select`; there is no `Confirm play` for it.
- Compare the Might to the printed bonus on the Gear card image; the catalog stores no Might for gear, the bonus lives in the card script (`mightBonus`).
- The unit must be `ready` or not: attaching works on an exhausted unit too.
