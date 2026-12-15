import type { CardScript } from "../schema";

/**
 * "Choose a unit. Its base Might becomes 5 this turn.
 * [Flow] :rb_energy_3: (You may play this from your trash for its Flow cost. Then banish it.)"
 *
 * The lasting change is a Delayed Passive this turn on the chosen unit that sets its base Might
 * in layer 2 (`setBaseMight`), so Might bonuses still add on top.
 */
export const DRAGON_FORM: CardScript = {
  name: "Dragon Form",
  abilities: [],
  keywords: [{ id: "flow", value: { energy: 3 } }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "baseMightFive",
            kind: "passive",
            effects: [
              {
                affects: { bound: "unit" },
                op: { kind: "setBaseMight", value: 5 },
                duration: "thisTurn",
              },
            ],
          },
        },
      },
    ],
  },
};
