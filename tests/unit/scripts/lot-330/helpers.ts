export * from "../lot-328/helpers";

import type { CardInstanceId, Seat } from "@/lib/sim/engine";
import { moveCard } from "@/lib/sim/engine";
import type { Game } from "../lot-328/helpers";

/** Passes Priority and answers decisions with the callback until the chain and walk settle. */
export function driveWith(
  game: Game,
  answer: (decision: NonNullable<Game["state"]["pendingDecision"]>) => unknown,
): void {
  for (let guard = 0; guard < 120; guard += 1) {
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
  throw new Error("The chain did not settle");
}

/** Moves a card from hand to its owner's trash and returns its new id. */
export function handToTrash(game: Game, id: CardInstanceId, seat: Seat): CardInstanceId {
  let moved = id;
  game.edit((draft) => {
    moved = moveCard(draft, id, { zone: "trash", seat });
  });
  return moved;
}
