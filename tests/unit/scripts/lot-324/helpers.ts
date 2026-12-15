export * from "../lot-323/helpers";

import { moveCard, type CardInstanceId, type Seat } from "@/lib/sim/engine";
import { def, type Game } from "../lot-323/helpers";

export const mindRune = def("Mind Rune");

export function toTrash(game: Game, id: CardInstanceId, seat: Seat): CardInstanceId {
  let moved = id;
  game.edit((draft) => {
    moved = moveCard(draft, id, { zone: "trash", seat });
  });
  return moved;
}
