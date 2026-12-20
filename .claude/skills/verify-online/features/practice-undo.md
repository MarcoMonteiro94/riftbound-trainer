# Practice room Undo/Redo

A room created with the hub option "Practice room (Undo)" lets both seats undo and redo the shared match history while the game is active, with the spectator seeing the same change and normal rooms staying without Undo/Redo.

## Sub-features

- `practice-room-create` creates a room with `online-practice` checked (seed 7, Annie × Garen) and records `online-lobby-mode` `data-practice="true"` ("Practice room · Undo and Redo available"); normal rooms show `data-practice="false"` ("Standard room") and no Undo/Redo controls on desktop or mobile.
- `practice-undo` plays `Traveling Merchant` from Player 1's hand, then Player 2 undoes from the mobile `board-rail` (`Board undo`): both seats and `/online/watch/<code>` return to the prior Base/runes/turn log/`data-seq` state.
- `practice-redo` redoes from the desktop header (`Redo`) and restores the played card, runes, log and `data-seq` on both seats and the spectator.
- `practice-practice-reconnect` undoes, closes the mobile seat, resumes by its stored token and keeps the undone state with `Board redo` enabled; redo still works and updates both seats + spectator.
- `practice-no-leak` scans each seat's WS frames for the opponent's hidden card names/config/deckLists and checks the spectator frames keep `legal: []` with no config/deckLists.
- `practice-normal-room` checks the hub default unchecked and no `undo-redo`/`Board undo`/`Board redo` in a normal room on desktop and mobile.

## How to get to it (user POV)

- On `/online?seed=7`, fill your name, check "Practice room (Undo)" and click Create room; have a friend open `/online/room/<code>` and a spectator open `/online/watch/<code>`.
- Select Annie for Player 1 and Garen for Player 2, press Ready on both, and finish the interactive setup (both pick a battlefield and `Go second`, keep hands, Start game).
- Player 1 selects `Select Traveling Merchant, …` and plays it to `Your Base`; Player 2 taps `Undo` in the bottom rail, Player 1 clicks `Redo` in the header, and the same states appear on the watch page.

## Driving it with verify-online

Preconditions:

- `.claude/skills/verify-online/scripts/doctor.sh` exits 0 on the launched stack; seed 7 with default starters gives `Traveling Merchant` in Player 1's hand.

- **CI parity.** `tests/e2e/online/practice-undo.spec.ts` drives the exact desktop (1440×900) + mobile (390×844) + spectator + reconnect path against the online fixture. There is no dedicated driver scenario for this feature yet; use the E2E spec and attach its screenshots/trace/video as evidence.
- **Selectors.** `online-practice`, `online-lobby-mode`, `undo-redo` (`Undo`/`Redo`), `board-rail` (`Board undo`/`Board redo`), `Your Base`/`Ana's Base`/`Player 1's Base`, `You: Runes`, `turn-log`, `data-seq` on `match-table`/`online-watch`.

## Gotchas

- `data-seq` on the board is the engine state seq and therefore goes back on Undo and forward on Redo; the protocol wire `seq` (snapshot/frame AND `stateSync`) stays monotonic and clients ignore older frames.
- The battlefield reveal is a locked prefix like in local practice: an Undo cannot cross it, so the first undoable steps are the ones after the reveal (turn order, mulligan, start, in-game actions).
- Only rooms created with the Practice option accept `undo`/`redo`; the server rejects lobby/finished/normal rooms and spectators with `not_allowed`.
- Spectator frames are the open-hands spectator projection (`legal: []`); do not assert hidden hands on `/online/watch`.
