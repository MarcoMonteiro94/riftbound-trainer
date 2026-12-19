# Spectator watch

A third person opens `/online/watch/<code>` (or enters the code in the hub's Watch a room form), sees `Match not started yet` while the room is in the lobby, then watches the real board update live as the two players start setup and play a card, with neutral `Player 1`/`Player 2` labels, no action controls, and attempts to act never change `data-seq`. Phase-1 requirement (Marco, 19/12): the spectator is just watching the game and has access to both players' hands — hiding hands/decks is not a requirement now (#957).

## Sub-features

- `watch-entry` reaches `/online/watch/<code>` from the hub `Watch a room` form and from the lobby `watch-link-lobby` href.
- `watch-lobby` shows `Match not started yet` with no `spectator-table` while the room is still in the lobby.
- `watch-live` switches to the board without reloading when the players start the match and keeps the spectator `data-seq` equal to the players' `data-seq`.
- `watch-neutral` shows `Player 1`/`Player 2`, no `You`/`Your`, and none of `play-action`, `setup-toggle`, `undo-redo`, `online-rematch`, `match-header`, `game-result`. It does **not** require hands to be hidden; the driver records hand-area counts without treating "no hands" as a pass criterion.
- `watch-hands-open` (phase-1 requirement, #957): once #957 lands, both players' real hand cards are visible read-only on `/online/watch/<code>` with neutral labels; until then the old redacted projection may show none. Do not duplicate #957 here.
- `watch-card` shows `Traveling Merchant` on Player 1's side and in the turn log when Player 1 plays it from hand.
- `watch-readonly` keeps `data-seq` unchanged after clicks/Escape on the spectator board, and closing the spectator does not disturb the players.

## How to get to it (user POV)

- Open `/online`, type the room code under `Watch a room` and press `Watch a room`; or open `/online/watch/<code>` directly (the lobby and result screens also link `Watch room`).
- Watch the lobby state change into the board as the two players press Ready, pick a battlefield and play a hand card.

## Driving it with verify-online

Preconditions:

- `.claude/skills/verify-online/scripts/doctor.sh` exits 0; two real player contexts create/join/ready with seed 7 and default decks.

- **Run.** `pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature spectator-watch`.
- **Lobby/live.** `report.json` records `spectator live board` with `seq`, a `watchTextSample`, viewport metrics and `handAreaCount`/`opponentHandAreaCount` (phase-1 open hands tracked by #957); screenshots `01-watch-lobby.png`, `02-spectator-live.png`.
- **Card.** `spectator sees card live` records `seqBeforePlay`/`seqAfterPlay` and `logContainsPlayer1: true`; screenshot `03-spectator-card-played.png`.
- **Read-only.** `spectator cannot act` records the unchanged `data-seq`, and `closing spectator leaves match intact` records both players still at the same `seq` with no result.
- **CI parity.** `tests/e2e/online/spectator.spec.ts` covers board/live/read-only/disconnect-grace/final-result and still carries the old #877 redaction/no-hands assertions; #957 updates those to assert both hands are visible while keeping player-vs-player hiding.
- **Board layout.** #929 already rebuilt `/online/watch` on the read-only match board and the driver passes at 1440×900 with no overflow; visual review remains human. The open-hands requirement is #957.

## Gotchas

- The spectator page is read-only by protocol; clicking cards/board is only a negative check (`data-seq` must not move), never a way to act.
- Do not assert that the spectator lacks hands or that hidden card names are absent from the watch board: the 19/12 requirement opens both hands in phase 1 (#957). Keep those hiding assertions for the two player seats, not for the spectator.
- Until #957 lands, the old server projection (`projectSpectatorState`) still redacts hands/decks; that is known pending work, not a driver failure.
- The spectator connects with `hello action:"spectate"` and no token/seat; do not reuse a player context's storage for it.
- The live board appears through the same WebSocket broadcast (`matchStart`/`state`); if the spectator opened the room before both players readied, wait for `spectator-table` to appear instead of reloading.
