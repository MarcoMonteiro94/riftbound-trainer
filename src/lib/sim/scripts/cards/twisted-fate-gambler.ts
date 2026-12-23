import type { CardScript } from "../schema";

/**
 * "When I attack, reveal the top rune of your rune deck, then recycle it. Do
 * one of the following based on its domain:
 * • :rb_rune_fury: — Deal 2 to an enemy unit here and 1 to all other enemy units here.
 * • :rb_rune_mind: — Draw 1.
 * • :rb_rune_order: — Stun an enemy unit."
 */
export const TWISTED_FATE_GAMBLER: CardScript = {
  name: "Twisted Fate - Gambler",
  abilities: [
    {
      id: "onAttackRuneDomain",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "revealTopRune", bind: "runeDomain" },
          {
            kind: "if",
            condition: { kind: "boundIs", bound: "runeDomain", value: "fury" },
            then: {
              kind: "doThis",
              step: {
                kind: "sequence",
                steps: [
                  {
                    kind: "choose",
                    filter: { type: "unit", controller: "enemy", location: "here" },
                    count: { exact: 1 },
                    bind: "target",
                  },
                  { kind: "deal", target: { bound: "target" }, amount: 2 },
                  {
                    kind: "deal",
                    target: {
                      type: "unit",
                      controller: "enemy",
                      location: "here",
                      not: { in: { bound: "target" } },
                    },
                    amount: 1,
                  },
                ],
              },
            },
            else: {
              kind: "if",
              condition: { kind: "boundIs", bound: "runeDomain", value: "mind" },
              then: { kind: "draw", amount: 1 },
              else: {
                kind: "if",
                condition: { kind: "boundIs", bound: "runeDomain", value: "order" },
                then: {
                  kind: "doThis",
                  step: {
                    kind: "sequence",
                    steps: [
                      {
                        kind: "choose",
                        filter: { type: "unit", controller: "enemy" },
                        count: { exact: 1 },
                        bind: "target",
                      },
                      { kind: "stun", target: { bound: "target" } },
                    ],
                  },
                },
              },
            },
          },
        ],
      },
    },
  ],
};
