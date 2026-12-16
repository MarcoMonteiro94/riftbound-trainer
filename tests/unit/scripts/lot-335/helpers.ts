export * from "../lot-387/helpers";

import type { Game } from "../lot-387/helpers";

/** Passes Priority and answers decisions with `answer` until the chain settles. */
export function drive(game: Game, answer: () => unknown): void {
  for (let guard = 0; guard < 80; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      game.decide(answer());
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The chain did not settle");
}
