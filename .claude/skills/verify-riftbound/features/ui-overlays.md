# UI overlays and board sheets

Covers every overlay above the `/practice` board — Setup sheet, Trash/pile viewers, Menu, Log, Help, decision panels (assign damage, distribute, chooseObjects, orderItems), the card preview/zoom dialog, the Confirm play/View card action bar, toasts, the match result and Concede/Leave — with deterministic DOM measurements instead of reading PNGs. Each case opens in a real seeded match (or a named layout scenario when marked) and is driven through `scripts/play/driver.ts`.

## Sub-features

- **Overlay matrix helper**: `tests/e2e/support/overlay-matrix.ts` (`auditOverlay`, `assertOverlay`, `clickCentre`, `OVERLAY_VIEWPORTS`, `OVERLAY_THEMES`, `setOverlayTheme`, `BOARD_CHROME_SELECTORS`).
- **Real fixtures**: `tests/e2e/support/overlay-fixtures.ts` (`reachTrashWithFiveCards`, `reachCombatDamageAssignment`, `reachLongOrderItems`) — Zed seed 12 Death Mark + Blood Rush brings 5 real cards into Trash; Garen seed 5 Punch First reaches 12 combat damage; Garen seed 300 reaches five simultaneous `orderItems` triggers.
- **Board spec**: `tests/e2e/overlay-matrix-practice.spec.ts` — Setup, Trash modal (390/360/844/1440, including landscape 844×390 above a visible bot toast), Menu/Log/Help, Play action bar + View card zoom, assign damage + Confirm, orderItems 5 + Confirm, distribute/chooseObjects scenarios, result/rematch, hot-seat Main Deck viewer over the battlefield. `tests/e2e/trash-viewer-1080.spec.ts` adds the full real-match Trash proof (topmost points, cards/title/close clicks, nested preview, inert, focus, restore).
- **Route/site spec**: `tests/e2e/overlay-matrix-routes.spec.ts` — all routes × 4 viewports × dark/light, plus `/cards` preview dialog and its scroll-lock/inert (#1068).
- **CI**: the specs are picked up by the existing Playwright projects (`desktop` = 1440x900, `mobile` = Pixel 7 coarse pointer, with 390/360/844 set inside the spec); no new job.

## How to get to it (user POV)

- **Setup**: start `/practice?vs=bot` (or use `pnpm play`), open the board icons' **Setup** (portrait/landscape phone) or header **Setup** on desktop; close with **Close setup** or Escape.
- **Trash**: in a real match put cards in Trash, tap the **Trash** pile (`README`: "You: Trash, N cards. Show the cards"); the modal dialog opens over the whole board and closes with **Close Trash**, Escape or a backdrop tap. The seeded recipe: Zed deck, seed 12, play **Death Mark**, pass the Chain, end the turn, play **Blood Rush** and answer Repeat = No → **Trash · 5 cards**.
- **Menu / Log / Help**: on phones **Menu** (top-right) holds Help/Log/Setup/Concede; the board-icon column opens **Board log** and **Board help**. Desktop uses the header controls and the side panel; Help opens the callout overlay.
- **Decisions**: combat damage opens after a Showdown (`Assign combat damage`, **Auto-assign**, **Confirm damage**); `orderItems` says **Put the items in order.** with ↑/↓ per item and **Confirm order**; distribute and chooseObjects can be reached through their named layouts.
- **Confirm play / View card**: tap a card in **Cards in your hand**; the action bar (`data-testid="play-action"`) offers **Confirm play**, **View card**, **Cancel**; View card opens the large preview dialog (Esc returns focus to View card).
- **Result / Concede / Leave**: header **Concede** → **Concede game** opens the result over the frozen board; **Leave** on the rail opens the leave guard.

## Driving it with Playwright

```bash
E2E_BASE_URL=http://localhost:3110 pnpm exec playwright test \
  tests/e2e/overlay-matrix-practice.spec.ts tests/e2e/overlay-matrix-routes.spec.ts \
  --project=desktop --project=mobile
```

Use `pnpm exec playwright test tests/e2e/overlay-matrix-practice.spec.ts --project=mobile --headed` to watch a phone run. The helper writes `OverlayAudit` JSON into the Playwright report (`cards-preview-*.json`, `setup-*.png`), and every assertion failure names the overlay, viewport, theme and measured point/box.

Checklist enforced on every overlay (`assertOverlay`):

1. **Topmost**: `document.elementFromPoint` at panel center, heading, each action/close and at board chrome/score nodes (`match-header`, `board-icons`, `board-rail`, `match-toasts`, score track nodes 0–8) hits the overlay, never the chrome or a marker.
2. **Close/primary in viewport and modal**: close and primary actions (`Close setup`, `Close help`, `Close preview`, `Auto-assign`, `Confirm damage`, `Confirm order`, `Confirm`, `New game`, …) are inside the overlay panel, inside the viewport, hit-test their center and are ≥44px (`clickCentre` also proves the hit before clicking).
3. **Background**: modal overlays require the background to be inert/aria-hidden (`requireInert`) or fully covered by the backdrop with focus trapped in the dialog; `chooseObjects` explicitly allows `[data-area="field"]` to stay live. Trash/pile viewers are modal dialogs (`role="dialog"`, `aria-modal="true"`, background inert/aria-hidden, focus trapped and returned to the pile); Menu/Log (non-modal popovers/drawers) require their chrome points to be covered where they intersect.
4. **No overflow/clipping**: document horizontal overflow ≤1px, panel horizontal overflow ≤1px (full-screen backdrop ≤2px for hidden scroll content), action bar stays visible after scrolling any internal scroll container to the end, and the page never scrolls when an internal list scrolls.
5. **Targets, focus, ARIA**: visible controls inside the overlay are ≥44px, initial focus is inside, Tab stays inside the dialog, Escape/Close restores focus to a visible control, and dialogs have `role=dialog`, `aria-modal="true"` and an accessible name.
6. **Close/actions work**: Confirm damage applies and closes the sheet; Confirm order reorders and advances `data-seq`; Trash opens/closes; Setup restores Menu; Help returns focus; New game changes the seed.

## Gotchas

- **Coarse pointer matters**: run phone viewports on the `mobile` project. In the desktop project at 390px, touch-only CSS (e.g. 44px log card-name links, the View card button) is still desktop/`hover: hover`, so desktop measurements do not replace the touch run.
- **`p1=local-verify` drift**: opening `/practice?...&p1=local-verify` in a clean browser fails with `Unknown deck "local-verify"`. The driver seeds `localStorage.riftbound.localDecks` with the `local-verify` draft before navigating (`startMatch`); for manual runs either use `pnpm play`/`startMatch`, omit `p1` to use the starter, or seed the draft first.
- **No deferred `test.fixme` remain** in the overlay matrix: Setup above chrome/inert/Escape (#1041), long orderItems sheet (#1050), `/cards` preview inert/scroll lock (#1068), result dialog ARIA (#1036) and the Trash/pile viewers over chrome/markers/toasts — including landscape 844×390 above the bot toast and the hot-seat Main Deck viewer over the battlefield — (#1080/#1082) are all active and verified dark/light. Keep the deterministic stacking/hit-test/inert/overflow assertions in `assertOverlay`.
- **Scenarios vs real play**: assign damage and orderItems run from real hand plays against the bot; `decision-distribute`/`decision-choose-objects` use named layout scenarios only to exercise those panels' layout, never as proof of a card/rule.
- **What stays manual/visual**: contrast, hierarchy, motion, aesthetic quality and screenshot review; the matrix proves geometry/stacking/ARIA/scroll/hit-test, not that a screen looks good.
- **Online**: response modal (#992) and online decision modals (#1031) live in `tests/e2e/online/response-modal-992.spec.ts` and `decision-modal-1031.spec.ts` (see `verify-online`); the practice matrix does not replace that two-browser proof.
