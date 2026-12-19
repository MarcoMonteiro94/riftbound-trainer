# Board card keyboard preview

Every visible card on the board that has no action of its own (a Legend without an ability, an exhausted unit, an attached gear tag) is a `View <card>` button in the Tab order; Enter or Space opens its large preview with the rules text, Close preview receives focus, Esc closes it and returns focus to the card control without scrolling the table.

## Sub-features

- `legend-view-control` makes Your Legend a `View <card>` button reachable by Tab when it has no ability of its own.
- `unit-view-control` does the same for a played unit on the Base or battlefield once it is exhausted (plain card, no Move action).
- `attached-gear-view-control` makes the attached gear tag a `View <card>` button after `Equip`.
- `keyboard-preview-dialog` opens `<card>, large preview` with Enter/Space, focuses `Close preview`, traps Tab, and closes with Esc back to the control without scrolling the board.

## How to get to it (user POV)

- Start a practice match against the bot (`azir`, seed `1`) and press Tab from the top of the page: focus reaches `View Annie - Dark Child, legend, ...` or `View Azir - Emperor of the Sands, legend, ...`; press Enter to open it and Esc to close.
- Play `Clockwork Keeper`, end the turn, play `Doran's Shield` and choose `Equip`; press Tab to the gear tag's `View Doran's Shield, gear, ...` button, and Enter to open it.
- Move `Clockwork Keeper` to `Altar to Unity` so it is exhausted; press Tab to `View Clockwork Keeper, unit, ...` and Space to open it.

## Driving it with Playwright (`scripts/play/driver.ts`)

Preconditions:

- Deck `azir`, seed `1`, desktop `1440x900`; the opening hand has `Clockwork Keeper` and the second turn has `Doran's Shield`.

- **Spec.** `E2E_BASE_URL=http://localhost:3110 pnpm exec playwright test tests/e2e/real-play/board-keyboard-893.spec.ts --project=desktop --workers=1`.
- **Legend.** From the top, Tab reaches a `BUTTON` named `View <Legend>, legend, ...` inside `Your Legend`; Enter opens `[role="dialog"][aria-label="<Legend>, large preview"]` with `card-text` visible and `Close preview` focused; Esc closes it and `document.activeElement` is the same View button (never a bare `role="img"`), with no board scroll.
- **Gear tag and unit.** Tab reaches `View Doran's Shield, gear, ...` in `Your Base`; Enter opens its dialog and Esc returns focus. Move the Keeper to `Altar to Unity`; Tab reaches `View Clockwork Keeper, unit, ... exhausted ...` in the battlefield; Space opens its dialog and Esc returns focus.
- **Proof.** The spec attaches screenshots for each focus/preview step plus the observed annotations (`proof.note`).

## Gotchas

- Cards that already have their own action (a hand card, a ready unit with Move, an ability toggle, a pick target, a gear that can be Equip'd) keep that single button; they do not get a nested View button. Ready units still offer `View card` in the Move popover (#891).
- Hidden and Facedown cards have no preview and are not offered as View controls.
- The dialog focus returns to the closest focusable control, so long-pressing a card inside a hand/action button never leaves focus on the inner image role.
