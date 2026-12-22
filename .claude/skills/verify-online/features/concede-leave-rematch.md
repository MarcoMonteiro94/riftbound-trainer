# Concede, leave and rematch

A player can concede from the real match header, both seats see the redacted concede wording and log, a single rematch vote only waits while the other seat sees the hint, two votes start a new match with a fresh seed and the same seats, and Leave room from the result returns to `/online` with the seat token cleared.

## Sub-features

- `concede-confirm` opens the modal `Confirm concede` dialog with `Concede game` and only then ends the match.
- `concede-result` shows `You conceded.` / `loss` on the conceding seat and `Your opponent conceded.` / `win` on the other, with `conceded` in both turn logs and both `data-seq="1"`.
- `rematch-vote-wait` disables the voter's button as `Waiting for Opponent…`, shows `Opponent wants a rematch.` on the other seat and does not start a match on one vote.
- `rematch-start` with the second vote clears the result, returns both seats to setup at `data-seq="0"` with the same seat and a new shared seed different from the original.
- `result-leave` sends `Leave room`, navigates to `/online`, removes the token from URL/storage, and leaves the opponent's result on screen.

## How to get to it (user POV)

- In a started room, use `Concede` in the match header (behind Menu on phones) and confirm `Concede game`; on the result press `Rematch`, or wait for the opponent to press `Rematch`; press `Leave room` to return to the hub.

## Driving it with verify-online

Preconditions:

- `.claude/skills/verify-online/scripts/doctor.sh` exits 0; seed 7 default decks.

- **Run.** `pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature concede-leave-rematch`.
- **Concede.** `report.json` records `concede` with both result cards, both turn logs' `conceded` text and `data-seq="1"`; screenshots `01-concede-result-a.png`, `02-concede-result-b.png`.
- **Rematch.** `rematch one vote waits` records `Waiting for Opponent…` and `Opponent wants a rematch.` with no new setup; `rematch starts new match` records both `match-source`s, `newSeed` different from 7, opposite seats and unchanged tokens; screenshots `03-rematch-waiting.png` through `06-rematch-new-setup-b.png`.
- **Leave.** `leave room from result` records the `/online` URL, `tokenCleared: true` and the opponent's still-visible result; screenshot `07-left-to-hub.png`.
- **CI parity.** `tests/e2e/online/concede.spec.ts` and `rematch.spec.ts` verify the same flow plus token/deck/hidden-card frame redaction.

## Gotchas

- The header `Concede` requires the inline `Concede game` confirmation; clicking only `Concede` does not end the match.
- A rematch reuses the same seats/tokens and draws a new seed; assert the seed changed instead of hard-coding the new value.
- Leave room clears the client token, so a seat that leaves cannot resume that seat afterwards even though the server kept the room record.
