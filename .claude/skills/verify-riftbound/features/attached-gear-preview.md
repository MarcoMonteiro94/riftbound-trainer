# Attached gear preview

An Equipment attached to a unit appears as a small tag inside the unit's card. Clicking or tapping the tag (or long-pressing it on a phone) opens the gear's large preview with its rules text, without selecting the host unit's Move or giving the click to the unit card.

## Sub-features

- `attached-gear-tag` shows the attached gear name inside its host unit card.
- `attached-gear-click` opens `<Gear>, large preview` on a desktop click with readable `card-text`; Escape closes it and Move stays unselected.
- `attached-gear-touch` gives the tag a 44px touch target on phones and opens the same dialog on a long press without taking the centre tap that moves the unit.
- `attached-gear-exhausted` opens the same dialog after the host unit has moved and is exhausted.

## How to get to it (user POV)

- Play the host unit, then a later turn play the Gear and choose `Equip`.
- Click the tag (`Doran's Shield` on `Clockwork Keeper`) while the unit is ready, or move the unit to a Battlefield and click or long-press the tag.
- On a phone, hold the tag for half a second.

## Driving it with Playwright (`scripts/play/driver.ts`)

Preconditions:

- Deck `azir`, seed `1`: turn 1 has `Clockwork Keeper`; turn 2 has `Doran's Shield`.

- **Spec.** `E2E_BASE_URL=http://localhost:3110 pnpm exec playwright test tests/e2e/real-play/gear-preview-892.spec.ts --workers=1` covers desktop and phone in one path: play Keeper (answer `No`), end turn, play Shield, Equip; click or long-press the tag; move Keeper to Altar to Unity; click or long-press the tag again.
- **Desktop.** A click on the centre of `[data-attached-to]` opens `[role="dialog"][aria-label="Doran's Shield, large preview"]` with `[data-testid="card-text"]` visible; Escape closes it and `Move Clockwork Keeper` keeps `aria-pressed="false"`.
- **Phone.** `[data-attached-hit]` measures at least 44px; a long press on the tag opens the same dialog; the centre of `Move Clockwork Keeper` still starts Move.
- **Proof.** `test-results/…/video.webm`, `trace.zip` and the spec's screenshots.

## Gotchas

- The tag is a sibling of the unit's Move/choose button, never inside it; an attached gear that is itself a target or can be Equipped again keeps that own action on click and still opens the preview on long press/hover.
- The 44px touch target starts at the tag's top edge below the card centre, so the unit's centre tap stays with Move; a click outside the visible pill is forwarded to the element underneath.
- The tag stays a compact 13px band on the board so card geometry and no-scroll layouts do not change; the preview dialog carries the readable rules text.
