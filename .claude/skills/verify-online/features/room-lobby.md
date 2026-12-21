# Room lobby

Two players in the same room see its code, seed, invite link and both seats; each chooses a deck, the opponent sees only the public deck summary, Ready/Cancel ready update both views, and both Ready clicks start the interactive setup at the same seed.

## Sub-features

- `lobby-identity` shows `Room <code> · Seed <n>`, the room code, Copy invite link and the lobby Watch room link.
- `lobby-deck` lets each seat switch between server-validated decks; the lobby label and the opponent's seat update with the chosen deck.
- `lobby-ready` disables Ready and shows `Cancel ready` while ready, with `Waiting for <name> to get ready…` on the ready seat and `<name> is ready. Press Ready to start.` on the other.
- `lobby-unready` restores Ready and `Your opponent is here. Press Ready to start.` on both seats.
- `lobby-start` with both seats ready transitions both to the interactive battlefield pick at the same code/seed and opposite seats, after the Match found dialog (#1164) with both names, legends, mode and **Enter match**.

## How to get to it (user POV)

- From `/online`, enter a name and press `Create room` (or join a link/code); the room code is shown in the lobby with the invite controls and two seat cards.
- Pick a deck in `Your deck`, press `Ready` and optionally `Cancel ready`; the opponent's screen updates live.

## Driving it with verify-online

Preconditions:

- `.claude/skills/verify-online/scripts/doctor.sh` exits 0; default starters are available even without saved decks.

- **Run.** `pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature room-lobby`.
- **Identity/decks.** `report.json` observes `lobby defaults` (code, source, `deckOptions`, watch link) and `deck selection` after switching Player 1 to Garen and back to Annie and Player 2 to Garen; screenshots `01-lobby.png`.
- **Ready states.** `ready waiting` records `Waiting for Bia to get ready…` / `Ana is ready. Press Ready to start.` with the disabled Ready and visible Cancel ready; screenshots `02-awaiting-opponent.png`, `03-unready.png`.
- **Start.** `ready starts interactive setup` records `Room <code> · Seed 7`, `data-seat="p1"`/`"p2"` and both battlefield picks visible; screenshot `04-setup.png`.
- **CI parity.** `tests/e2e/online/lobby-table.spec.ts` and `match-cards.spec.ts` drive the same lobby states.

## Gotchas

- **Saved decks are global in this phase.** Without login/accounts the `decks` table has no owner and the local Postgres is shared: every `Guest` sees every saved deck in `/decks`, `/play` and the room's `online-deck-select` (`saved:*` options in `deckOptions`). Confirmed in the 19/12 friends test; not a bug this phase (user scoping comes with Supabase/auth) and not a reason to fail the driver or open a feature issue.
- Deck changes are only accepted in the lobby; changing a deck after Ready un-readies the seat server-side, so the driver switches decks before pressing Ready.
- Seat names come from the signed-in account: the hub prefills `Your name` with it and a direct `/online/room/<code>` link falls back to it (a name typed in the hub still wins). The server default `Player 1`/`Player 2` only applies when both are absent.
- Ready state updates arrive over WebSocket; assert on the status text instead of a fixed sleep.
