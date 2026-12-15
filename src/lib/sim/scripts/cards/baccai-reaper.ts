import type { CardScript } from "../schema";

/** "When I attack, you may pay :rb_rune_fury: to give me [Assault 2] this turn." */
export const BACCAI_REAPER: CardScript = {
  name: "Baccai Reaper",
  abilities: [
    {
      id: "onAttackPayAssault",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      cost: { power: ["fury"] },
      effect: {
        kind: "grantKeyword",
        target: "self",
        keyword: "assault",
        value: 2,
        duration: "thisTurn",
      },
    },
  ],
};
