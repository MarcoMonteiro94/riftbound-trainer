import type { CardScript } from "../schema";

/**
 * "When you recycle a rune, you may exhaust me to play a Gold gear token
 * exhausted. / When one or more enemy units die, ready me."
 */
export const SIVIR_BATTLE_MISTRESS: CardScript = {
  name: "Sivir - Battle Mistress",
  abilities: [
    {
      id: "onRuneRecyclePlayGold",
      kind: "triggered",
      printedLine: 0,
      trigger: { event: "runeActivated", ability: "recycle", player: "you" },
      optional: true,
      cost: { exhaustSelf: true },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    },
    {
      id: "onEnemyUnitsDieReady",
      kind: "triggered",
      printedLine: 1,
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "enemy" },
        batch: true,
      },
      effect: { kind: "ready", target: "self" },
    },
  ],
};
