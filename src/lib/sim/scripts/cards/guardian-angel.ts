import type { CardScript } from "../schema";

/**
 * "[Equip] :rb_rune_calm:. If I would die, kill Guardian Angel instead. Heal
 * me, exhaust me, and recall me."
 *
 * A segunda linha é Effect Text (136): enquanto o Equipment está Attached, a
 * unidade equipada ganha a replacement de morte, cuja fonte é a unidade
 * (`self`) e cujo Equipment vinculado (`linkSource`) morre no lugar dela.
 */
export const GUARDIAN_ANGEL: CardScript = {
  name: "Guardian Angel",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["calm"] } }],
  effectText: [
    {
      id: "guardianAngelInstead",
      kind: "replacement",
      event: "kill",
      filter: { self: true },
      mode: "instead",
      replaceWith: [
        { kind: "kill", target: { bound: "linkSource" } },
        { kind: "heal", target: { bound: "event" } },
        { kind: "exhaust", target: { bound: "event" } },
        { kind: "recall", target: { bound: "event" } },
      ],
    },
  ],
};
