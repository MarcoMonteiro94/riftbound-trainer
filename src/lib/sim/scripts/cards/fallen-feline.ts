import type { CardScript } from "../schema";

/**
 * "When you play me, name a spell. While I'm at a battlefield, opponents can't
 * play spells with that name."
 *
 * The Play Effect names the spell and stores it on the permanent (`namedCard`,
 * public); the passive restriction blocks only spells with that name while
 * Fallen Feline is at a battlefield.
 */
export const FALLEN_FELINE: CardScript = {
  name: "Fallen Feline",
  abilities: [
    {
      id: "onPlayNameSpell",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "chooseName", among: "spell", bind: "name", persist: "namedCard" },
    },
    {
      id: "blockNamedSpells",
      kind: "passive",
      condition: { kind: "source", filter: { location: "battlefield" } },
      effects: [
        {
          affects: { player: "opponent" },
          op: { kind: "restriction", action: "playSpell", namedCard: true },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
