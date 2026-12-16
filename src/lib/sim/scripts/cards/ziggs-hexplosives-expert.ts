import type { CardScript } from "../schema";

/**
 * "[1][A], [E]: Play a Bomb gear token to a battlefield. (It has [Deploy].
 * When it dies, deal 2 to an enemy there and kill your other Bombs there.)"
 */
export const ZIGGS_HEXPLOSIVES_EXPERT: CardScript = {
  name: "Ziggs - Hexplosives Expert",
  abilities: [
    {
      id: "playBomb",
      kind: "activated",
      cost: { energy: 1, power: ["A"], exhaustSelf: true },
      effect: { kind: "playToken", token: "Bomb", count: 1, location: "chosenBattlefield" },
    },
  ],
};
