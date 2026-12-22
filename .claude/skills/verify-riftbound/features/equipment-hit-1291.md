# Equipment hit target and battlefield Abilities

The attached Equipment tags stay visually over the unit, but the centre of the unit still selects, moves or chooses it (and opens its Abilities on an exhausted battlefield unit); each tag still opens its own large preview and keeps its touch target.

## Sub-features

- 1, 2 and 3 Equipment on the same unit, ready and exhausted, in the Base and at a battlefield, at 390x844, 844x390 and 1440x900.
- Centre `elementFromPoint` and real click reach Move/Choose/Abilities (not the attached tag).
- Each `[data-attached-to]` label opens its large preview; the mobile `[data-attached-hit]` area stays at least 44px tall.
- `Abilities of Azir - Ascendant` receives the click on an exhausted battlefield unit (#1297).

## How to get to it (user POV)

Play against the bot on `/practice` with deck `equipment-hit-1291` (Opening: Eye of the Herald, Soul Sword, Steel Paws, Doran's Shield) and seed 7698. The E2E uses the passive `PASSIVE_BOT_DECK` so the Equipment host survives.

## Driving it with the driver

Run `tests/e2e/real-play/equipment-hit-1291.spec.ts` (desktop 1440x900; mobile 390x844 and 844x390): it plays from the hand, attaches Equipment over turns, moves the unit between Base and battlefield, queries `elementFromPoint` at the unit centre, clicks the centre with the mouse, opens every Equipment label and checks the touch area.

## Gotchas

- Moving to an uncontrolled battlefield opens a Non-Combat Showdown; pass Focus to return to Main before testing Move.
- `Block` needs two legal units to keep its target choice open; the test plays Apprentice Smith before Block on turn 5 and confirms the target.
- The centre strip is only on action controls (`button:not(.cardViewButton)` and ability controls), so the inert View card still lets its attached tag open the preview (#892).
