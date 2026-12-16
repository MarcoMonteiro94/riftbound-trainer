import type { CardScript } from "../schema";

const TAGS = ["Bird", "Cat", "Dog", "Poro"] as const;

const costLessFor = (tag: (typeof TAGS)[number]): CardScript["abilities"][number] => ({
  id: `costLess${tag}`,
  kind: "passive",
  condition: {
    kind: "count",
    filter: { type: "unit", controller: "friendly", tags: [tag] },
    compare: { op: "gte", value: 1 },
  },
  effects: [
    {
      affects: "self",
      op: { kind: "modifyCost", discount: { amount: 1 } },
      duration: "whileSourceOnBoard",
    },
  ],
});

/**
 * "I enter ready. Reduce my cost by [1] for each of the following tags among
 * your units — Bird, Cat, Dog, and Poro. When I attack while your units have
 * all 4 tags, [Stun] an enemy unit here."
 */
export const DAISY: CardScript = {
  name: "Daisy!",
  abilities: [
    {
      id: "enterReady",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
    ...TAGS.map(costLessFor),
    {
      id: "onAttackStunEnemyHere",
      kind: "triggered",
      trigger: {
        event: "combatStarted",
        role: "attacker",
        filter: { self: true },
        condition: {
          kind: "all",
          conditions: TAGS.map((tag) => ({
            kind: "count" as const,
            filter: { type: "unit" as const, controller: "friendly" as const, tags: [tag] },
            compare: { op: "gte" as const, value: 1 },
          })),
        },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", location: "here" },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "stun", target: { bound: "enemy" } },
        ],
      },
    },
  ],
};
