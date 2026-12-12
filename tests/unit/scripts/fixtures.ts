import type { Step } from "@/lib/sim/engine";

/**
 * A fake action step (the real ones come with the step issues): it binds
 * `bind` and reads whatever `{ bound }` its `from` holds. Only used through
 * `validateScript`, which checks action steps generically.
 */
export const fakeAction = (fields: { bind?: string; from?: unknown }): Step =>
  ({ kind: "fakeAction", ...fields }) as unknown as Step;

/**
 * A leaf step while there are no action kinds yet: creates a do-nothing
 * delayed passive whose ability id is `id` (ids must be unique on a card).
 */
export const leaf = (id: string) => ({
  kind: "createDelayed" as const,
  delayed: {
    window: { duration: "thisTurn" as const },
    ability: {
      id,
      kind: "passive" as const,
      effects: [
        {
          affects: "self" as const,
          op: { kind: "untargetable" as const },
          duration: "thisTurn" as const,
        },
      ],
    },
  },
});

/** A script with the 4 printed structures and a step that creates a Delayed Ability. */
export const fullScript = {
  name: "Test Card",
  keywords: [
    { id: "assault", value: 2 },
    {
      id: "legion",
      ability: {
        id: "legionDiscount",
        kind: "passive",
        effects: [
          { affects: "self", op: { kind: "modifyCost", energy: -2 }, duration: "permanent" },
        ],
      },
    },
    { id: "equip", value: { energy: 1, power: ["C"] } },
  ],
  abilities: [
    {
      id: "aura",
      kind: "passive",
      condition: {
        kind: "all",
        conditions: [
          { kind: "turn", whose: "yours" },
          {
            kind: "count",
            filter: { type: ["unit", "gear"], might: { op: "gte", value: 3 } },
            compare: { op: "gte", value: 2 },
          },
        ],
      },
      effects: [
        {
          affects: { type: "unit", controller: "friendly", location: "here", self: false },
          op: { kind: "grantKeyword", keyword: { id: "shield", value: 1 } },
          duration: "whileSourceOnBoard",
        },
        {
          affects: "self",
          op: { kind: "permission", fromZone: "trash", timing: "reaction" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "saveFromDeath",
      kind: "replacement",
      limit: { per: "turn", times: 1 },
      replaces: { event: "unitKilled", filter: { self: true } },
      optional: true,
      instead: { kind: "payToDo", cost: { energy: 1 }, step: leaf("leaf1") },
    },
    {
      id: "pump",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: {
        exhaustSelf: true,
        power: ["fury", "A"],
        discard: { count: 1, filter: { tags: ["Poro"] } },
        payAny: { of: "energy", bind: "paid" },
      },
      effect: {
        kind: "chooseMode",
        count: 1,
        modes: [
          {
            kind: "repeat",
            times: { bound: "paid" },
            step: { kind: "doThis", step: leaf("leaf2") },
          },
          { kind: "repeat", times: { upTo: 2 }, step: leaf("leaf5") },
          {
            kind: "createDelayed",
            delayed: {
              window: { duration: "thisTurn", once: true },
              ability: {
                id: "nextSpell",
                kind: "passive",
                effects: [
                  {
                    affects: { type: "spell", controller: "friendly" },
                    op: { kind: "modifyCost", energy: -1 },
                    duration: "thisTurn",
                  },
                ],
              },
            },
          },
        ],
      },
    },
    {
      id: "onAttack",
      kind: "triggered",
      trigger: { event: "combatStarted", filter: { self: true }, role: "attacker" },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "may", step: { kind: "doThis", step: leaf("leaf3") } },
          { kind: "ifYouDid", then: leaf("leaf4") },
        ],
      },
    },
  ],
};
