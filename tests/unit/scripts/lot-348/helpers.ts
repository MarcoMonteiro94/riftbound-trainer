export * from "../lot-336/helpers";

import { moveCard, type CardInstanceId, type Seat } from "@/lib/sim/engine";
import type { Game } from "../lot-336/helpers";

export function handToTrash(game: Game, id: CardInstanceId, seat: Seat): CardInstanceId {
  let moved = id;
  game.edit((draft) => {
    moved = moveCard(draft, id, { zone: "trash", seat });
  });
  return moved;
}
