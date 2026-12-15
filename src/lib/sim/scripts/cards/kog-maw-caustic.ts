import type { CardScript } from "../schema";

/**
 * "[Deathknell] — Deal 4 to all units at my battlefield." The dead unit's
 * Location is carried to the trigger's resolution, so `hereBattlefield` still
 * finds the battlefield where it died (and nothing when it died in a Base).
 */
export const KOG_MAW_CAUSTIC: CardScript = {
  name: "Kog'Maw - Caustic",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellDealFour",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: {
          kind: "deal",
          target: { type: "unit", location: "hereBattlefield" },
          amount: 4,
        },
      },
    },
  ],
};
