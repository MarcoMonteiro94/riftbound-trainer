import type { CardScript } from "../schema";

/**
 * "[Action]. Give a unit [Assault 2] and [Ganking] this turn."
 */
export const VAULT_BREAKER: CardScript = {
  name: "Vault Breaker",
  abilities: [],
  keywords: [{ id: "action" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "grantKeyword",
        target: { bound: "unit" },
        keyword: "assault",
        value: 2,
        duration: "thisTurn",
      },
      {
        kind: "grantKeyword",
        target: { bound: "unit" },
        keyword: "ganking",
        duration: "thisTurn",
      },
    ],
  },
};
