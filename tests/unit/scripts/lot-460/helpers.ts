export * from "../lot-336/helpers";

import type { Game } from "../lot-336/helpers";

/** Passes Priority (and lets the Chain resolve) until a decision is pending or nothing is left. */
export function passUntilDecision(game: Game, max = 40): void {
  for (let guard = 0; guard < max; guard += 1) {
    if (game.state.pendingDecision !== null) return;
    if (game.state.chain.items.length === 0) return;
    game.passBoth();
  }
  throw new Error("The game did not reach a decision");
}
