# Hub entry

A player opens `/online`, sees the create/join/Quick match/watch entries, gets clear English validation for bad seeds or room codes, creates a named room with an optional seed, shares its invite link, and joins a friend's room by code; a third player, an unknown code or an invalid route gets a readable error instead of a broken screen.

## Sub-features

- `hub-seed` rejects a non-numeric seed from `?seed=` and disables Create room with the English range message.
- `hub-join-code` validates a malformed room code locally (4–16 uppercase letters and digits) without leaving `/online`.
- `hub-watch-code` validates the Watch a room code with the same rule.
- `hub-create` creates a room as Player 1 with the typed name, optional seed and a sessionStorage token (never in the URL).
- `hub-copy-invite` copies `/online/room/<code>` and flips the button to `Link copied`.
- `hub-join` lets Player 2 join through the hub with a name; both lobbies show presence and `Your opponent is here`.
- `hub-errors` shows `Room is full` for a third seat, `Room ZZZZZZZZ was not found` for an unknown code, and `Room not found` / `That room code is not valid.` for a malformed route.

## How to get to it (user POV)

- Open `/online` from the Play hub or directly; the hub has `Create room`, `Join with code`, `Quick match` and the `Watch a room` form.
- Open `/online?seed=abc` to see the seed validation state; open `/online/room/<code>` directly (or with a bad code) to hit the room route states.

## Driving it with verify-online

Preconditions:

- `.claude/skills/verify-online/scripts/doctor.sh` exits 0 on the launched stack.

- **Run.** `pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature hub-entry` (add `--headed` to watch). Evidence lands in `out/verify/evidence/hub-entry/`.
- **Seed.** `report.json` records `seed validation` with `Seed must be a whole number between 0 and 4294967295.` and `createDisabled: true`; screenshot `01-hub-seed-error.png`.
- **Create/copy.** The `create room` observation lists a `[A-Z2-9]{4,16}` code, `tokenStored: true` and a URL without the token; `copy invite link` shows `Link copied` and the `/online/room/<code>` URL; screenshots `02-hub.png`, `03-lobby-created.png`, `04-both-in-lobby.png`.
- **Rejections.** `third seat rejected` has `Room is full`, `unknown room` has `Room ZZZZZZZZ was not found`, `invalid room route` has `That room code is not valid.`; screenshot `05-room-full.png`.
- **CI parity.** The same create/join/error paths are covered by `tests/e2e/online/lobby-table.spec.ts` and `match-cards.spec.ts`.

## Gotchas

- The Create room name is optional; an empty name becomes `Player 1`. Names over 24 characters are blocked by the input's `maxLength`.
- Room codes exclude `0`, `1`, `I` and `O`; the generated code is 8 characters even though the schema accepts 4–16.
- The hub input strips non-digits from the seed as you type, so `?seed=abc` is the reliable way to prove the validation message.
- Clipboard writes need a secure context/host permission; if the clipboard cannot be read, the button state and fallback invite URL are still the proof.
- `tests/e2e/online-entry-926.spec.ts` pins the Quick match button height (44–52px) and its top alignment with the Watch a room form after #939.
