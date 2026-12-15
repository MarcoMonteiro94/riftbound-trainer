import type { CardScript } from "../schema";

/**
 * ":rb_exhaust:: The next spell you play this turn deals 1 Bonus Damage.": an
 * activated ability creates a `once` Delayed Passive for this turn that gives
 * the controller's next spell 1 Bonus Damage (712–715, 391.4).
 */
export const RAVENBORN_TOME: CardScript = {
  name: "Ravenborn Tome",
  abilities: [
    {
      id: "nextSpellBonus",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn", once: true, filter: { type: "spell" } },
          ability: {
            id: "nextSpellBonusDamage",
            kind: "passive",
            effects: [
              {
                affects: { player: "you" },
                op: { kind: "bonusDamage", amount: 1 },
                duration: "thisTurn",
              },
            ],
          },
        },
      },
    },
  ],
};
