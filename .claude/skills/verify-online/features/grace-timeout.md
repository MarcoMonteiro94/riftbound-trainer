# Grace timeout

If a disconnected seat does not resume within the server's disconnect grace, the server concedes that absent seat, and the remaining player sees the normal win result with `Your opponent conceded.` and the final board.

## Sub-features

- `grace-presence` shows the opponent-disconnected presence banner on the present seat as soon as the other page closes.
- `grace-concede` ends the match with `You win`, `Your opponent conceded.` and `data-outcome="win"` when the grace expires.
- `grace-seq` keeps the match table's `data-seq` consistent with the server's concede result.

## How to get to it (user POV)

- Start a match with both players, then close one player's tab and wait past the server's grace; the other player's screen shows the game result with the concede wording.

## Driving it with verify-online

Preconditions:

- Relaunch the stack with a short grace after any earlier run: `.claude/skills/verify-online/scripts/cleanup.sh && VERIFY_ONLINE_DISCONNECT_GRACE_MS=1500 .claude/skills/verify-online/scripts/launch.sh && .claude/skills/verify-online/scripts/doctor.sh`.
- The driver adds 15 seconds of slack to `disconnectGraceMs` when waiting for the result.

- **Run.** `pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature grace-timeout`.
- **Result.** `report.json` records `grace expired concedes absent seat` with `configuredGraceMs`, the banner, the result text (`You win` / `Your opponent conceded.`) and `seq`; screenshot `01-grace-result.png`.
- **CI parity.** The short-grace test in `tests/e2e/online/reconnect.spec.ts` and the spectator drop test in `spectator.spec.ts` cover the same server rule plus WS frame redaction.

## Gotchas

- With the default 90000 ms grace the scenario waits over a minute; relaunch with `VERIFY_ONLINE_DISCONNECT_GRACE_MS=1500` for verification.
- The absent seat's token remains valid server-side for rematch, but the page is closed; do not expect the closed page to see the result.
- A connected spectator must not prevent the grace from expiring; the spectator feature and CI spec cover that interaction.
