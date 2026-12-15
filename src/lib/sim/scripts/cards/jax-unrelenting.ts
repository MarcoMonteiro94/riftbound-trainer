import type { CardScript } from "../schema";

/**
 * "[Weaponmaster]. When you attach an Equipment to me, you may pay [1] to
 * draw 1."
 */
export const JAX_UNRELENTING: CardScript = {
  name: "Jax - Unrelenting",
  abilities: [
    {
      id: "onAttachDraw",
      kind: "triggered",
      trigger: {
        event: "attached",
        filter: { self: true },
        attachFilter: { tags: ["Equipment"] },
      },
      optional: true,
      cost: { energy: 1 },
      effect: { kind: "draw", amount: 1 },
    },
  ],
  keywords: [{ id: "weaponmaster" }],
};
