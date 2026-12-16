import type { Game } from "../lot-319/helpers";

export * from "../lot-319/helpers";

/**
 * Answers the decisions that come up, in order, and passes Priority until the Chain is empty.
 * Unlike `cast`, a decision raised by a trigger while the Chain resolves gets its answer too.
 */
export function drive(game: Game, answers: readonly unknown[] = []) {
  const queue = [...answers];
  for (let guard = 0; guard < 60; guard++) {
    if (game.state.pendingDecision) {
      if (queue.length === 0)
        throw new Error(
          `A decision is pending and no answer is left: ${JSON.stringify(game.state.pendingDecision)}`,
        );
      game.decide(queue.shift() as never);
    } else if (game.state.chain.items.length > 0) {
      game.passBoth();
    } else {
      break;
    }
  }
  if (queue.length > 0) throw new Error(`Unused answers: ${JSON.stringify(queue)}`);
  return game;
}

/** Plays `defId` and drives it to completion with `answers`. */
export function play(game: Game, defId: string, answers: readonly unknown[] = [], payWith?: never) {
  game.play(defId, payWith ? { payWith } : undefined);
  return drive(game, answers);
}
