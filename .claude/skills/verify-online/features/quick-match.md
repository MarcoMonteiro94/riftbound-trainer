# Quick match

A player on the Play table (`/online`, #1302) picks a deck, presses Find Casual match and waits in the opponent's seat, can cancel, is paired with the next player into one shared room, sees **Match found** on the same table (opponent name and Legend, countdown, **Enter now**) before the interactive setup, while a third player stays in the queue and is not pulled into the already matched pair. Each ticket carries its own deck choice to the match.

## Sub-features

- `quick-deck` picks the deck with `Change deck` (tiles `deck-tile-annie`/`deck-tile-garen`, default Annie) and sends the chosen `DeckChoice` in `queue join`; old clients that omit it fall back to Annie.
- `quick-wait` shows `Searching for a Casual opponent…` (`queue-status`) and `Cancel search` (`queue-cancel`) after `play-go`.
- `quick-cancel` cancels during the wait, restores `play-go` and keeps the player on `/online`.
- `quick-pair` pairs two contexts that pressed `play-go` into the same `/online/room/<code>` with Player 1/Player 2 seats and the setup board.
- `match-found` (#1164/#1206/#1302) shows the found state on the table for up to 5 seconds or until **Enter now** (`match-found-enter`); if the opponent leaves first, the remaining seat returns to the queue with a clear notice. Rooms joined by code still use the Match found dialog. `tests/e2e/online/match-found-1164.spec.ts` drives casual, ranked, private room by code and opponent-drop with two browsers; `tests/e2e/online/match-found-names-1206.spec.ts` checks the real names in all three modes.
- `quick-third` keeps a third waiter on `/online` with no match and no pairing, and lets them cancel.

## How to get to it (user POV)

- Open `/online` (or `/play` in Online mode) and press `Find Casual match`; the opponent's seat shows the search until another player queues.
- `Cancel search` gives the table back; with two players the browser navigates automatically to the room.

## Driving it with verify-online

Preconditions:

- `.claude/skills/verify-online/scripts/doctor.sh` exits 0; port 3001 serves the online server.

- **Run.** `pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature quick-match`.
- **Wait/cancel.** `report.json` records `cancel wait` with `url: .../online`; screenshot `01-searching.png`.
- **Pair.** `paired` records the shared code and opposite seats `p1`/`p2`; both tables show the interactive setup and `match-source` contains `Room <code>`; screenshot `02-paired-setup.png`.
- **Third.** `third player stays out` records the third URL still `/online` after the pair already reached setup.
- **CI parity.** `tests/e2e/online/matchmaking.spec.ts` scans the pair's WS frames for hidden-card leaks and runs the same cancel/third-player paths; `tests/e2e/online/quick-match-deck.spec.ts` chooses Garen at 1440×900 and 390×844, checks the setup uses the chosen deck and checks the Annie fallback.

## Gotchas

- The match creates the room and the table counts down before navigating; the verify driver and flow harness auto-click **Enter now**; E2E specs that assert the found state pass `autoEnterMatch: false` to `newAuthedContext`.
- The third context must not receive a `matched` frame; the driver's DOM check is the quick proof, while the CI spec also scans frames.
- If a queue request races the server, cancel may complete after the other context already leaves; always use fresh contexts for a rerun.
