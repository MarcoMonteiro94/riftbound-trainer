# Action timers

Each connected seat with a legal action sees a live `mm:ss` clock; if the seat stops acting, the server applies a legal deterministic timeout intent instead of conceding, and both seats' `data-seq` and turn log advance by themselves.

## Sub-features

- `timer-clock` shows the `player-clock` value (`mm:ss`) on the table.
- `timer-auto-intent` advances both seats' `data-seq` without any click when the action deadline expires.
- `timer-log` reflects the automatic action in the turn log on the waiting seat.

## How to get to it (user POV)

- Start a match in a room (create with a seed, join, Ready both) and simply stop clicking; the clock on the seat plate counts down and the server resolves a legal setup action when it reaches zero.

## Driving it with verify-online

Preconditions:

- Relaunch the stack with a short action timeout after any earlier run: `.claude/skills/verify-online/scripts/cleanup.sh && VERIFY_ONLINE_ACTION_TIMEOUT_MS=2500 .claude/skills/verify-online/scripts/launch.sh && .claude/skills/verify-online/scripts/doctor.sh`.
- The driver reads `actionTimeoutMs` from `out/verify/online/instance.json` and waits up to four timeouts plus 15 seconds.

- **Run.** `pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature action-timers`.
- **Before/after.** `report.json` records `action timeout advanced` with `configuredActionTimeoutMs`, `seqBefore`, `seqAfter`, `clockBefore` (`mm:ss`), and before/after turn-log excerpts; screenshots `01-before-timeout.png`, `02-after-timeout.png`.
- **CI parity.** `tests/e2e/online/timeouts.spec.ts` runs the same server-timeout path with a short `ONLINE_ACTION_TIMEOUT_MS` and scans frames for hidden cards.

## Gotchas

- With the default 300000 ms timeout the scenario still works but takes minutes; always relaunch with a short timeout for verification.
- Only a connected seat with a legal action gets a deadline; closing a page tests the disconnect grace feature instead.
- The timeout never chooses Concede; reaching a finished game by timeout alone is not expected in one setup step.
