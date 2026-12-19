# Mobile 390x844

On a 390×844 touch viewport a player can open the online hub, create a room, see the lobby and the interactive setup, play a card from the hand on the real table, and see the concede result; the hub/lobby/table/result fit the viewport with no horizontal overflow and the tracked touch targets meet the 44px minimum.

## Sub-features

- `mobile-hub` opens `/online` on 390×844 with the create/join/Quick match/watch entries reachable.
- `mobile-lobby` creates a room and shows the lobby with deck select, Ready and Leave room reachable.
- `mobile-setup-table` joins a second player, readies both, completes the interactive setup and reaches Turn 1 on the phone layout.
- `mobile-play` plays `Traveling Merchant` from hand and the opponent's phone sees it on `Ana's Base` and in the turn log.
- `mobile-concede-result` concedes via the header Menu and shows the result with Rematch and Leave room reachable.
- `mobile-layout` records horizontal/vertical overflow and touch-target bounding boxes for the hub, lobby, setup, table and result.

## How to get to it (user POV)

- Open `/online` on a phone (or a 390×844 browser viewport), create a room with a name and optional seed, join from a second phone/browser with the link, press Ready, finish setup, play a card from the hand, then open the Menu → Concede → Concede game.

## Driving it with verify-online

Preconditions:

- `.claude/skills/verify-online/scripts/doctor.sh` exits 0; the driver opens both player contexts with `viewport: 390×844`, `hasTouch: true` and `isMobile: true`.

- **Run.** `pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature mobile-390x844`.
- **Layout.** `report.json` records `layout:hub`, `layout:lobby`, `layout:lobby-joined`, `layout:setup-mobile`, `layout:table-mobile`, `layout:result-mobile` metrics and `targets:hub`/`targets:lobby`/`targets:result` sizes; screenshots `01-hub-mobile.png` through `08-result-mobile.png`.
- **Play.** `mobile hand play` records `Traveling Merchant` in the opponent's `Ana's Base`; screenshots `06-card-played-mobile.png`, `07-opponent-sees-card-mobile.png`.
- **Result.** Both result cards show the concede wording and `online-rematch`/`online-leave` are visible; `08-result-mobile.png`.
- **CI parity.** The online CI specs run on the desktop project; this driver is the first-class phone check for the online flow until mobile online specs are added.

## Gotchas

- On phones the header controls (Concede/Leave) live behind the `match-menu-toggle` Menu button; the driver opens it before clicking.
- The driver fails on horizontal overflow everywhere and on any vertical overflow of the setup/table board; the workspace shell must stay off the match table (#941). Hub/lobby pages may scroll vertically as normal pages.
- Touch emulation sets `hover: none`; avoid hover-only menus or coordinate clicks.
