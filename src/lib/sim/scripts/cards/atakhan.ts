import type { CardScript } from "../schema";

/**
 * "You may kill a friendly unit as an additional cost to play me. If you do,
 * I cost [1] less for each Energy it costs and [order] less for each Power it
 * costs. [Ganking]. When I attack, the defender must kill one of their units
 * here."
 */
export const ATAKHAN: CardScript = {
  name: "Atakhan",
  abilities: [
    {
      id: "onAttackDefenderKillsUnitHere",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            when: "resolution",
            chooser: "opponent",
            filter: { type: "unit", controller: "friendly", location: "here" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "kill", target: { bound: "unit" } },
        ],
      },
    },
  ],
  keywords: [{ id: "ganking" }],
  additionalCosts: [
    {
      id: "kill",
      optional: true,
      cost: { kill: { filter: { type: "unit", controller: "friendly" } } },
      paid: [
        { discount: { component: "energy", fromPaid: "energy" } },
        { discount: { component: "power", fromPaid: "power" } },
      ],
    },
  ],
};
