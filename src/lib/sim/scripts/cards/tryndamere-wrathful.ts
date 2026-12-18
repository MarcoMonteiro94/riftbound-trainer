import type { CardScript } from "../schema";

/**
 * "[Ganking]. When I'm dealt damage and survive, if I'm at a battlefield →
 * Put a +1 might counter on me. Then, if this is the third time you've played
 * this ability this turn, you gain 1 point." The +1 might counter is a Buff
 * (701). The engine numbers each play of a triggered ability in its frame
 * (`abilityPlays`), so "third time" reads that with `boundIs`. A unit that
 * dies from the damage is no longer at a battlefield, so it does not trigger.
 */
export const TRYNDAMERE_WRATHFUL: CardScript = {
  name: "Tryndamere - Wrathful",
  abilities: [
    {
      id: "growWhenDamaged",
      kind: "triggered",
      trigger: {
        event: "damageDealt",
        filter: { self: true },
        condition: { kind: "source", filter: { location: "battlefield" } },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "buff", target: "self" },
          {
            kind: "if",
            condition: { kind: "boundIs", bound: "abilityPlays", value: 3 },
            then: { kind: "gainPoint", amount: 1 },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "ganking" }],
};
