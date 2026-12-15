import type { CardScript } from "../schema";

/**
 * ":rb_energy_1::rb_rune_mind:: Draw 1. / :rb_energy_4::rb_rune_mind::rb_rune_mind::rb_rune_mind::rb_rune_mind:,
 * :rb_exhaust:: Score 1 point. / Use my abilities only while I'm at a battlefield."
 */
export const RENATA_GLASC_MASTERMIND: CardScript = {
  name: "Renata Glasc - Mastermind",
  abilities: [
    {
      id: "drawOne",
      kind: "activated",
      cost: { energy: 1, power: ["mind"] },
      condition: { kind: "source", filter: { location: "battlefield" } },
      effect: { kind: "draw", amount: 1 },
    },
    {
      id: "scoreOne",
      kind: "activated",
      cost: { energy: 4, power: ["mind", "mind", "mind", "mind"], exhaustSelf: true },
      condition: { kind: "source", filter: { location: "battlefield" } },
      effect: { kind: "gainPoint", amount: 1 },
    },
  ],
};
