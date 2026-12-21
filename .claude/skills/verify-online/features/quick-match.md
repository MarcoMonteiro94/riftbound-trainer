# Quick match

A player chooses a deck on the hub (starters + legal saved decks, default Annie), presses Quick match and waits in the queue, can cancel and return to the hub, is paired with the next player into one shared room, sees the **Match found** modal (both players, own deck, opponent legend, mode, ranked ratings) before the interactive setup, while a third player stays in the queue and is not pulled into the already matched pair. Each ticket carries its own deck choice to the match.

## Sub-features

- `quick-deck` offers `quick-match-deck` (44px, default `starter:annie`) and sends the chosen `DeckChoice` in `queue join`; old clients that omit it fall back to Annie.
- `quick-wait` shows `Searching for an opponent…` and a Cancel button after pressing Quick match.
- `quick-cancel` cancels during the wait, restores Quick match and keeps the player on `/online`.
- `quick-pair` pairs two contexts that pressed Quick match into the same `/online/room/<code>` with Player 1/Player 2 seats and the setup board.
- `match-found` (#1164/#1206) shows the Match found dialog for up to 5 seconds or until **Enter match**, with both real account names on the cards, subtitle and avatar initials; if the opponent leaves while it is open, the remaining seat returns to the queue with a clear notice. `tests/e2e/online/match-found-1164.spec.ts` drives casual, ranked, private room by code and opponent-drop with two browsers; `tests/e2e/online/match-found-names-1206.spec.ts` checks the real names in all three modes.
- `quick-third` keeps a third waiter on `/online` with no table and no pairing, and lets them cancel.

## How to get to it (user POV)

- Open `/online` and press `Quick match`; the hub shows the waiting status and Cancel until another player presses Quick match.
- Cancel during the wait to return to the hub; with two players the browser navigates automatically to the room.

## Driving it with verify-online

Preconditions:

- `.claude/skills/verify-online/scripts/doctor.sh` exits 0; port 3001 serves the online server.

- **Run.** `pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature quick-match`.
- **Wait/cancel.** `report.json` records `cancel wait` with `url: .../online`; screenshot `01-searching.png`.
- **Pair.** `paired` records the shared code and opposite seats `p1`/`p2`; both tables show the interactive setup and `match-source` contains `Room <code>`; screenshot `02-paired-setup.png`.
- **Third.** `third player stays out` records the third URL still `/online` after the pair already reached setup.
- **CI parity.** `tests/e2e/online/matchmaking.spec.ts` scans the pair's WS frames for hidden-card leaks and runs the same cancel/third-player paths; `tests/e2e/online/quick-match-deck.spec.ts` chooses Garen at 1440×900 and 390×844, checks the setup uses the chosen deck and checks the Annie fallback.

## Gotchas

- Quick match creates the room and starts the interactive setup behind the Match found dialog; the dialog is modal (`inert` table) and closes by **Enter match** or the 5s countdown. The verify driver and flow harness auto-click **Enter match**; E2E specs that assert the dialog pass `autoEnterMatch: false` to `newAuthedContext`.
- The third context must not receive a `matched` frame; the driver's DOM check is the quick proof, while the CI spec also scans frames.
- If a queue request races the server, cancel may complete after the other context already leaves; always use fresh contexts for a rerun.
