import type { CardScript } from "../schema";

/**
 * "[Deflect]. Your Equipment everywhere have [Quick-Draw]." (errata, #1405)
 *
 * Dois efeitos: um nas cartas na mão (o timing [Reaction]) e um no board, que é
 * o que o Play Effect de [Quick-Draw] lê quando o Equipment entra, venha de onde
 * vier.
 */
export const JAX_UNMATCHED: CardScript = {
  name: "Jax - Unmatched",
  abilities: [
    {
      id: "equipmentEverywhereQuickDraw",
      kind: "passive",
      effects: [
        {
          affects: { type: "gear", tags: ["Equipment"], controller: "friendly", zone: "hand" },
          op: { kind: "grantKeyword", keyword: { id: "quickDraw" } },
          duration: "whileSourceOnBoard",
        },
        {
          affects: { type: "gear", tags: ["Equipment"], controller: "friendly" },
          op: { kind: "grantKeyword", keyword: { id: "quickDraw" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "deflect" }],
};
