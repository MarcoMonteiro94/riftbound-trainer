import type { CardScript } from "../schema";

/**
 * "Discard 1, :rb_exhaust:: Choose a friendly unit. The next time it would die
 * this turn, you may pay [C] to heal it, exhaust it, and recall it instead.
 * (Send it to base. This isn't a move.)" (errata oficial; o catálogo ainda
 * traz o texto antigo)
 *
 * A ativada paga o descarte e o exhaust como custo-base; o efeito escolhe a
 * unidade e registra uma Delayed Replacement (391.3) para o resto do turno,
 * que, na próxima morte daquela unidade, pergunta se o controlador paga uma
 * Fury para trocar a morte por heal + exhaust + recall.
 */
export const UNLICENSED_ARMORY: CardScript = {
  name: "Unlicensed Armory",
  abilities: [
    {
      id: "discardExhaustProtectUnit",
      kind: "activated",
      cost: { discard: { count: 1 }, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          {
            kind: "createDelayed",
            delayed: {
              window: { duration: "thisTurn", once: true },
              ability: {
                id: "nextDeathPayFuryRecall",
                kind: "replacement",
                event: "kill",
                filter: { in: { bound: "unit" } },
                mode: "instead",
                may: true,
                cost: { power: ["fury"] },
                replaceWith: [
                  { kind: "heal", target: { bound: "event" } },
                  { kind: "exhaust", target: { bound: "event" } },
                  { kind: "recall", target: { bound: "event" } },
                ],
              },
            },
          },
        ],
      },
    },
  ],
};
