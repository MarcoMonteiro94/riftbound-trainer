# Friend room

Two players in the same room see each other on the Play table; each changes deck until ready, `Cancel ready` undoes it, and both ready start the interactive setup at the same seed.

## Sub-features

- `lobby-identity` shows the room code and Copy invite link while the friend is missing.
- `lobby-deck` lets each seat change deck through the Play deck window; the other side updates.
- `lobby-ready` turns `I’m ready` into `Cancel ready`; status reads `Starts when <name> is ready.` and `<name> is ready. The match starts when you’re both ready.`
- `lobby-unready` restores `I’m ready` on both seats.
- `lobby-start` with both seats ready transitions both to the interactive battlefield pick, after the Match found dialog (#1164).

## How to get to it (user POV)

- From `/online?view=room`, press `Create a room` (or join a link/code).
- `Change deck`, `I’m ready` and optionally `Cancel ready`; the friend's screen updates live.

## Driving it with verify-online

Preconditions:

- `.claude/skills/verify-online/scripts/doctor.sh` exits 0; default starters are available even without saved decks.

- **Run.** `pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature room-lobby`.
- **Identity/decks.** `report.json` observes `lobby defaults` (code, seed) and `deck selection` after switching Player 1 to Garen and back; screenshot `01-lobby.png`.
- **Ready states.** `ready waiting` records `Starts when Bia is ready` / `Ana is ready. The match starts…` with `Cancel ready` visible; screenshots `02-awaiting-opponent.png`, `03-unready.png`.
- **Start.** `ready starts interactive setup` records `Room <code> · Seed 7`, `data-seat="p1"`/`"p2"` and both battlefield picks visible; screenshot `04-setup.png`.
- **CI parity.** `tests/e2e/online/lobby-table.spec.ts` and `match-cards.spec.ts` drive the same lobby states.

## Gotchas

- **Saved decks are global in this phase.** Without login/accounts the `decks` table has no owner and the local Postgres is shared: every `Guest` sees every saved deck in `/decks`, `/play` and the room's deck window. Confirmed in the 19/12 friends test; not a bug this phase (user scoping comes with Supabase/auth) and not a reason to fail the driver or open a feature issue.
- Deck changes are only accepted in the lobby; changing a deck after Ready un-readies the seat server-side, so the driver switches decks before pressing Ready.
- Seat names come from the signed-in account; there is no name field.
- Ready state updates arrive over WebSocket; assert on the status text instead of a fixed sleep.
