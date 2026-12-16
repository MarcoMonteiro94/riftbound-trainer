import type { CardScript } from "../schema";

/**
 * "[Empower] [2][Chaos]. When I become [Empowered], you may choose a unit in
 * your trash with Energy cost no more than [3] and Power cost no more than
 * [rainbow]. Play it to your base, ignoring its cost."
 */
export const TAIL_CLOAKED_MATRIARCH: CardScript = {
  name: "Tail-Cloaked Matriarch",
  abilities: [
    {
      id: "onEmpoweredMayPlayTrashUnit",
      kind: "triggered",
      trigger: { event: "becameEmpowered", filter: { self: true } },
      optional: true,
      effect: {
        kind: "playCardFrom",
        from: "trash",
        filter: {
          type: "unit",
          cost: { op: "lte", value: 3 },
          powerCost: { op: "lte", value: 1 },
        },
        cost: { ignore: { all: true } },
        location: "base",
      },
    },
  ],
  keywords: [{ id: "empower", value: { energy: 2, power: ["chaos"] } }],
};
