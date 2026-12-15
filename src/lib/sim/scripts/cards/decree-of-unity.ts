import type { CardScript } from "../schema";

/** "Kill an enemy Chaos (:rb_rune_chaos:) unit or gear." */
export const DECREE_OF_UNITY: CardScript = {
  name: "Decree of Unity",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: ["unit", "gear"], controller: "enemy", domain: "chaos" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "kill", target: { bound: "target" } },
    ],
  },
};
