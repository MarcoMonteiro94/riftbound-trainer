# Hidden

A player who controls a battlefield hides a Hidden card there for a cost, sees it in the Facedown Zone, cannot play it that turn, and plays it from the Facedown Zone on a later turn.

## Sub-features

- `hidden-conquer` takes an empty battlefield with a unit so a card can be hidden.
- `hidden-hide` moves a Hidden card from the hand to the Facedown Zone via `Hide card`.
- `hidden-wait` shows `Hidden this turn: play it on a later turn` and a disabled card.
- `hidden-play` plays it from Facedown on the next turn and empties the zone.

## How to get to it (user POV)

- Select a card with the `Hidden` keyword in the hand and choose `Hide card` (needs a controlled battlefield).
- On a later turn select the card in the `Facedown Zone` and play it.

## Driving it with Playwright (`scripts/play/driver.ts`)

Preconditions:

- Deck `azir`, seed `1`: `Clockwork Keeper` and `Block` (Hidden spell, `Give a unit Shield 3 and Tank`) are in the opening hand; `Altar to Unity` is empty.

- **Conquer.** Run `E2E_BASE_URL=http://localhost:3110 pnpm play --deck azir --seed 1 --steps "play:Clockwork Keeper,no,end,move:Clockwork Keeper>Altar to Unity,focus,hide:Block,snapshot:hidden.png" --out out/verify/evidence/hidden`. After `focus` the battlefield header reads `Controlled by you` and the score is 1–0.
- **Hide.** After `hide:Block` the `Facedown Zone at Altar to Unity` region holds `Block, spell, cost 2, ready, Action, Hidden, facedown` and Block is gone from the hand.
- **Next turn.** Run `E2E_BASE_URL=http://localhost:3110 pnpm play --deck azir --seed 1 --steps "play:Clockwork Keeper,no,end,move:Clockwork Keeper>Altar to Unity,focus,hide:Block,end,facedown:Block,pay:Block,target:Clockwork Keeper,pass,snapshot:played.png" --out out/verify/evidence/hidden`. After `pay:Block` the decision asks for a target; after `target:` and `pass` the Facedown Zone is empty and Keeper's label shows Tank. The Playwright version, with assertions on desktop and mobile, is `E2E_BASE_URL=http://localhost:3110 pnpm exec playwright test tests/e2e/real-play/hidden.spec.ts --workers=1`.
- **Proof.** Screenshots `1-hidden-this-turn`, `2-playable-next-turn`, `3-played-from-facedown` in the spec's `test-results/…`, plus video and trace.

## Gotchas

- The `Pass Focus` button only exists during the Showdown right after the move; skipping it leaves the battlefield uncontrolled.
- Playing from Facedown on a phone uses the floating `Confirm play` button; on desktop it is `Auto pay for Block`.
- The hand card and the Facedown card share the label `Select Block`; scope hand queries to the `Cards in your hand` list.
- The bot's later turns depend on the exact click sequence; do not add extra clicks (e.g. extra passes) or the run diverges from the documented one.
- Em 2560x1300 a carta da Facedown Zone e o chip `Auto pay` têm de ficar dentro da battlefield; `tests/e2e/real-play/facedown-autopay.spec.ts` cobre isso com a seed 1 (#790).
