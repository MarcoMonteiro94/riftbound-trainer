import type { CardScript } from "../schema";

/**
 * "[Deflect]. [Ganking]. When I move, [Add] :rb_energy_1::rb_rune_rainbow:."
 */
export const JHIN_MURDEROUS_ARTIST: CardScript = {
  name: "Jhin - Murderous Artist",
  abilities: [
    {
      id: "onMoveAdd",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: { kind: "add", energy: 1, universal: 1 },
    },
  ],
  keywords: [{ id: "deflect" }, { id: "ganking" }],
};
