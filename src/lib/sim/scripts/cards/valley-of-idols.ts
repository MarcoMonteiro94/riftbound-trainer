import type { CardScript } from "../schema";

/**
 * "When a player plays a unit here, they may pay :rb_energy_1: to [Buff] it."
 * The trigger matches the battlefield chosen for the play; the event player
 * pays and Buffs the played unit (`it`).
 */
export const VALLEY_OF_IDOLS: CardScript = {
  name: "Valley of Idols",
  abilities: [
    {
      id: "onUnitPlayedHereMayPayBuff",
      kind: "triggered",
      actor: "eventPlayer",
      optional: true,
      cost: { energy: 1 },
      trigger: { event: "cardPlayed", filter: { type: "unit" }, here: true },
      effect: { kind: "buff", target: { bound: "it" } },
    },
  ],
};
