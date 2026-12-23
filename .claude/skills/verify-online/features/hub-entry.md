# Friend room entry

A player opens `/online?view=room` (the Play table in Friend mode, #1303; plain `/online` searches for an opponent), creates a room, shares its code or invite link, or joins a friend's room by code. A wrong code or a full room shows the error on the code field; a full room can be watched.

## Sub-features

- `hub-join-code` keeps Join and Watch disabled until the code is complete.
- `hub-create` creates a room with the account's name, optional `?seed=` and a localStorage token (never in the URL).
- `hub-copy-invite` copies `/online/room/<code>` and flips the button to `Copied`.
- `hub-join` lets Player 2 join by code; both see the other on the table.
- `hub-errors` shows `No room with this code. Check it with your friend.` and `This room is full. You can watch instead.`

## How to get to it (user POV)

- Open `/online?view=room`: Create a room, `Have a room code?` (phone: `I have a code`), Join and Watch.
- Open `/online/room/<code>` directly, or with a bad code, to hit the link states.

## Driving it with verify-online

Preconditions:

- `.claude/skills/verify-online/scripts/doctor.sh` exits 0 on the launched stack.

- **Run.** `pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature hub-entry` (add `--headed` to watch). Evidence lands in `out/verify/evidence/hub-entry/`.
- **Create/copy.** `create room` lists a `[A-Z2-9]{4,16}` code, `tokenStored: true` and a URL without the token; `copy invite link` shows `Copied`; screenshots `01-friend-table.png`, `02-room-created.png`, `04-both-in-room.png`.
- **Rejections.** `unknown code` (`03-no-room.png`), `third seat can only watch` (`05-room-full.png`) and `invalid room route`.
- **CI parity.** `tests/e2e/online/friend-room-1303.spec.ts` and `play-hub-1005.spec.ts`.

## Gotchas

- The screen has no name or seed field: the seat name is the account's (tests override it with `__RIFTBOUND_ONLINE_NAME__`) and the seed only comes from `?seed=`.
- A guest brings the equipped deck (Annie by default); the driver equips Garen before joining.
- Clipboard writes need a secure context/host permission; if the clipboard cannot be read, the button state is still the proof.
