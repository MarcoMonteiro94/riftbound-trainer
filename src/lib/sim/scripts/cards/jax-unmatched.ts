import type { CardScript } from "../schema";

/**
 * "[Deflect]. Each Equipment in your hand has [Quick-Draw]."
 *
 * O passivo concede [Quick-Draw] às cartas ainda na mão (o timing [Reaction]).
 * Como o efeito de Play Effect de [Quick-Draw] é lido quando a carta já entrou
 * no board, um trigger próprio de Jax anexa o Equipment jogado da mão que não
 * tem [Quick-Draw] impresso — o já impresso usa o Play Effect normal, sem
 * duplicar.
 */
export const JAX_UNMATCHED: CardScript = {
  name: "Jax - Unmatched",
  abilities: [
    {
      id: "equipmentInHandQuickDraw",
      kind: "passive",
      effects: [
        {
          affects: { type: "gear", tags: ["Equipment"], controller: "friendly", zone: "hand" },
          op: { kind: "grantKeyword", keyword: { id: "quickDraw" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "attachEquipmentPlayedFromHand",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: {
          type: "gear",
          tags: ["Equipment"],
          controller: "friendly",
          playedFromHand: true,
          not: { keyword: "quickDraw" },
        },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "attach", card: { bound: "it" }, to: { bound: "unit" } },
        ],
      },
    },
  ],
  keywords: [{ id: "deflect" }],
};
