import type { CardScript } from "../schema";

/**
 * "When I attack, you may pay :rb_rune_mind: to play a card with [Hidden] from
 * your hand here, ignoring its cost."
 *
 * "Here" é o battlefield do combate em curso; o `force` deixa a carta entrar
 * ali mesmo sem permissão de Local padrão.
 */
export const AVA_ACHIEVER: CardScript = {
  name: "Ava Achiever",
  abilities: [
    {
      id: "onAttackPlayHiddenHere",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      cost: { power: ["mind"] },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            when: "resolution",
            filter: { type: "battlefield", inShowdown: true },
            count: { exact: 1 },
            bind: "battlefield",
          },
          {
            kind: "playCardFrom",
            from: "hand",
            filter: { keyword: "hidden" },
            cost: { ignore: { all: true } },
            location: {
              kind: "battlefield",
              at: { bound: "battlefield" },
              force: true,
            },
          },
        ],
      },
    },
  ],
};
