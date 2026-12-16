import type { CardScript } from "../schema";

/**
 * "When I move, reveal the top card of your Main Deck. If it's a unit, draw it.
 * Otherwise, put it in your trash and give me +2 :rb_might: this turn."
 */
export const PAKAA_PROTECTOR: CardScript = {
  name: "Pakaa Protector",
  abilities: [
    {
      id: "onMoveRevealUnitOrTrashPump",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "reveal", amount: 1, bind: "revealed" },
          {
            kind: "if",
            condition: { kind: "bound", bound: "revealed" },
            then: {
              kind: "sequence",
              steps: [
                {
                  kind: "chooseFromLooked",
                  from: { bound: "revealed" },
                  filter: { type: "unit" },
                  count: { exact: 1 },
                  bind: "chosen",
                },
                { kind: "moveLooked", target: { bound: "chosen" }, to: "hand", bind: "drawn" },
                {
                  kind: "if",
                  condition: { kind: "not", condition: { kind: "bound", bound: "drawn" } },
                  then: {
                    kind: "sequence",
                    steps: [
                      { kind: "burn", amount: 1 },
                      { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  ],
};
