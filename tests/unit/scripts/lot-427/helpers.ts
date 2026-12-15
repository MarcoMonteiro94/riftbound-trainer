export * from "../lot-331/helpers";

import { moveCard, type CardInstanceId, type Seat } from "@/lib/sim/engine";
import type { Game } from "../lot-331/helpers";

/** Moves a card from hand to its owner's trash and returns its new id. */
export function handToTrash(game: Game, id: CardInstanceId, seat: Seat): CardInstanceId {
  let moved = id;
  game.edit((draft) => {
    moved = moveCard(draft, id, { zone: "trash", seat });
  });
  return moved;
}
