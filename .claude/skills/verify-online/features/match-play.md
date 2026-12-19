# Match play

Two humans complete the interactive setup, see the same board with the opponent's hand hidden, play a unit from the real hand, pass through an Annie ready-runes decision and Chain priority, then move a unit to a battlefield to open a Showdown where Focus and Pass Focus are visible to both seats.

## Sub-features

- `match-setup` has both seats pick a battlefield, choose turn order, keep the opening hand and start the game.
- `match-hidden-hand` keeps the opponent's hidden card names out of the DOM on both seats.
- `match-hand-play` plays `Traveling Merchant` from Player 1's hand (auto-pay/destination + Confirm as needed), moving the card to `Your Base` / `Ana's Base` and advancing `data-seq` and both turn logs.
- `match-decision` shows Player 2 `Waiting for Ana` / `Ana has a decision to make.` while Player 1 answers Annie - Dark Child's ready-runes decision.
- `match-chain` requires both seats to pass Priority on the Chain and shows `You have Priority` / `Waiting for Ana` with the hint `You'll get Priority if Ana passes.`.
- `match-showdown` opens a Showdown with `Focus: You` / `Focus: Ana`, `You have Focus` / `Waiting for Ana`, `You'll get Focus if Ana passes.` and closes after both `Pass Focus`.
- `match-no-leak` scans each seat's WS frames for the opponent's hidden card names.

## How to get to it (user POV)

- Create a room at `/online?seed=7`, join with the code, pick the default starters (Annie for Player 1, Garen for Player 2), press Ready on both and finish the battlefield pick, turn-order pick, mulligan and Start game.
- On the table, select a hand card (`Select Traveling Merchant, …`), choose the destination/auto-pay if shown, answer prompts in the `Decision` panel, use `End Turn`, and move `Traveling Merchant` to `Void Gate`; play `Gust` in reaction and use `Pass Focus` on the battlefield prompt.

## Driving it with verify-online

Preconditions:

- `.claude/skills/verify-online/scripts/doctor.sh` exits 0; default starters and seed 7 give the opening hands named above.

- **Run.** `pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature match-play`.
- **Setup/turn.** `report.json` records `turn 1 priority` (`Your Turn` on Player 1, `Waiting for Ana` on Player 2) and `aHand` labels; screenshot `01-turn-1.png`.
- **Play.** `card played from hand` records `seqBefore`/`seqAfter`, `Your Base` and `Ana's Base` text; screenshot `02-card-on-base.png`.
- **Decision/chain/showdown.** Observations `decision waits for opponent`, `priority chain passes`, `showdown chain priority`, `showdown focus` and `showdown closed` record the exact status titles/details/hints; screenshots `03-decision-waiting.png` through `07-showdown-focus-b.png`.
- **CI parity.** `tests/e2e/online/priority-chain-showdown.spec.ts` and `match-cards.spec.ts` cover the same path in CI.

## Gotchas

- The online table reuses the same board functions/components as `/practice` against the bot (`Table`/`MatchTable`/`PlayTable`, cards, runes, piles, log, decisions); only the online chrome differs. Verify board behavior against the bot match first; online-only removals come later.
- Both players choosing `Go second` on the turn-order pick makes Player 1 the first player for seed 7; changing the choice can change which hand has `Traveling Merchant` / `Gust`.
- Do not click board coordinates; selectors use accessible names (`Select Traveling Merchant, …`, `Move here: Void Gate`, `Pass Focus`, `Confirm play`).
- `Pass Focus` only exists while the Showdown prompt is open; act on the seat whose prompt is showing after the opponent passes.
- Board art can be blank when offline; the assertions read card names/accessible labels, not pixels.
- While the match is active the Setup drawer's room panel offers Watch room and Leave room but no Rematch vote; Rematch appears only on the finished result (#940).
