import type { CardScript } from "../schema";

/**
 * "[Weaponmaster]. When I conquer a battlefield that was uncontrolled, deal
 * damage equal to my Might to an enemy unit in a base." The trigger reads the
 * battlefield's control status right before the Conquer: the printed wording
 * says "open", and Riot's erratum clarifies it as a battlefield that was
 * uncontrolled before the Conquer (which is why the engine reads the status
 * before the event).
 */
export const YONE_BLADEMASTER: CardScript = {
  name: "Yone - Blademaster",
  abilities: [
    {
      id: "onConquerUncontrolledDealMight",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        filter: { self: true },
        beforeBattlefieldStatus: "uncontrolled",
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", location: "base" },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "deal", target: { bound: "enemy" }, amount: { mightOf: "self" } },
        ],
      },
    },
  ],
  keywords: [{ id: "weaponmaster" }],
};
