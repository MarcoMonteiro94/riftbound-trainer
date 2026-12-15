import type { CardScript } from "../schema";

/**
 * "[Assault 3]. If an opponent controls a battlefield, I enter ready.
 * When I conquer, you may pay :rb_energy_1: to return me to my owner's hand."
 */
export const VAYNE_HUNTER: CardScript = {
  name: "Vayne - Hunter",
  abilities: [
    {
      id: "enterReadyIfEnemyControlled",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: {
        kind: "count",
        filter: { type: "battlefield", controller: "enemy" },
        compare: { op: "gte", value: 1 },
      },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
    {
      id: "onConquerReturn",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      optional: true,
      cost: { energy: 1 },
      effect: { kind: "returnToHand", target: "self" },
    },
  ],
  keywords: [{ id: "assault", value: 3 }],
};
