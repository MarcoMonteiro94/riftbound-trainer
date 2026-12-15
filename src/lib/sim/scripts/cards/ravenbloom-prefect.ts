import type { CardScript } from "../schema";

/** "When an opponent plays a gear, you may banish me to banish it." */
export const RAVENBLOOM_PREFECT: CardScript = {
  name: "Ravenbloom Prefect",
  abilities: [
    {
      id: "onOpponentGearBanishBoth",
      kind: "triggered",
      optional: true,
      trigger: { event: "cardPlayed", player: "opponent", filter: { type: "gear" } },
      cost: { banishSelf: true },
      effect: { kind: "banish", target: { bound: "it" } },
    },
  ],
};
