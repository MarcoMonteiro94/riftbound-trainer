# Reconnect

When one seat's page disappears during a match, the other seat sees a presence banner saying the opponent disconnected and waits; the missing seat reopens the room with its stored seat token inside the grace window, gets the same seat and current snapshot, clears the banner, and continues the match.

## Sub-features

- `reconnect-banner` shows `presence-notice` with `disconnected` / `waiting` on the remaining seat without ending the match.
- `reconnect-resume` reopens `/online/room/<code>` with the seat's stored token and restores the same `data-seat`, `data-seq` and pending battlefield pick.
- `reconnect-continue` lets the resumed seat act, advancing both seats' `data-seq`.
- `reconnect-banner-clear` removes the presence banner on the other seat as soon as the token reconnects.

## How to get to it (user POV)

- In an active room, close one player's tab (or lose that page), watch the other tab show the opponent disconnected banner, then open the room link again in that player's browser profile; the app resumes by the token in sessionStorage.

## Driving it with verify-online

Preconditions:

- `.claude/skills/verify-online/scripts/doctor.sh` exits 0; run after launching with the default long grace (`VERIFY_ONLINE_DISCONNECT_GRACE_MS=30000` or higher) so the resume happens before the grace expires.

- **Run.** `pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature reconnect`.
- **Banner.** On the remaining seat `report.json` records `opponent disconnected` with `configuredGraceMs`, the banner text and unchanged `seq: 1`; screenshot `01-presence-banner.png`.
- **Resume.** The new page in the missing seat's context restores `data-seat="p2"`, `data-seq="1"` and the battlefield pick; `resumed seat continues` records `tokenSame: true`, `bannerGone: true` and `seqAfterResumePick: 2`; screenshot `02-resumed-table.png`.
- **CI parity.** `tests/e2e/online/reconnect.spec.ts` covers both the within-grace resume and the short-grace concede path.

## Gotchas

- `sessionStorage` is per-tab; a brand-new page needs the stored `riftbound.online.session.<code>` value copied in (what the app wrote when the seat first joined/created the room), never game state.
- Reopening with a fresh context without the token joins as a new player and gets `Room is full`/`Room is already playing`—that is not a resume.
- The grace timer runs on the server; if the resume takes longer than the configured grace the seat is conceded (covered by [grace-timeout](./grace-timeout.md)).
