export * from "../lot-325/helpers";

import { moveCard, type CardInstanceId, type Seat } from "@/lib/sim/engine";
import type { Game } from "../lot-325/helpers";

export function toTrash(game: Game, id: CardInstanceId, seat: Seat): CardInstanceId {
  let moved = id;
  game.edit((draft) => {
    moved = moveCard(draft, id, { zone: "trash", seat });
  });
  return moved;
}

/** Passes Priority and answers decisions until the chain and the walk settle. */
export function drive(
  game: Game,
  handlers: {
    yesNo?: boolean;
    pick?: (options: readonly CardInstanceId[]) => readonly CardInstanceId[];
    location?: (options: readonly string[]) => string;
  } = {},
): void {
  for (let guard = 0; guard < 80; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "yesNo") {
        game.decide(handlers.yesNo ?? true);
      } else if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly CardInstanceId[];
        game.decide([...(handlers.pick ? handlers.pick(options) : [options[0]!])]);
      } else if (decision.kind === "chooseLocation") {
        const options = decision.options as readonly string[];
        game.decide(handlers.location ? handlers.location(options) : options[0]!);
      } else {
        throw new Error(`Unexpected decision ${decision.kind}`);
      }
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
