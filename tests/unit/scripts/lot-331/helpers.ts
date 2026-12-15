export * from "../lot-328/helpers";

import type { GameState } from "@/lib/sim/engine";
import type { Game } from "../lot-328/helpers";

export type Decision = NonNullable<GameState["pendingDecision"]>;

/** Answers every pending decision with `answer` and passes Priority until the game settles. */
export function driveWith(game: Game, answer: (decision: Decision) => unknown, max = 200): void {
  for (let guard = 0; guard < max; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      game.decide(answer(decision));
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The game did not settle");
}
