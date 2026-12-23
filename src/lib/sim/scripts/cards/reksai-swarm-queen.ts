import type { CardScript } from "../schema";

/**
 * "When I attack, you may reveal the top 2 cards of your Main Deck. You may
 * banish one, then play it. If it is a unit, you may play it here. Recycle the
 * rest." (errata, #1405)
 */
export const REKSAI_SWARM_QUEEN: CardScript = {
  name: "Rek'Sai - Swarm Queen",
  abilities: [
    {
      id: "onAttackRevealPlay",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      effect: {
        kind: "sequence",
        steps: [
          { kind: "reveal", amount: 2, bind: "revealed" },
          {
            kind: "chooseFromLooked",
            from: { bound: "revealed" },
            count: { upTo: 1 },
            bind: "chosen",
            action: "play",
          },
          { kind: "banish", target: { bound: "chosen" }, bind: "banished" },
          {
            kind: "playCardFrom",
            from: "banishment",
            filter: { in: { bound: "banished" } },
            location: { kind: "here", additional: true },
          },
          { kind: "recycle", target: { bound: "revealed" } },
        ],
      },
    },
  ],
};
