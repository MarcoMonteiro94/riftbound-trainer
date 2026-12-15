import type { CardScript } from "../schema";

/**
 * "If you play me to a battlefield, I enter ready. [Action][>]
 * :rb_energy_1::rb_rune_rainbow:, :rb_exhaust:: [Stun] an enemy unit attacking
 * here."
 *
 * The readiness is a replacement of its own entrance (369.3) filtered by the
 * Location the play chose (at the entrance, not after it). The activated
 * ability stuns an enemy unit designated Attacker at its battlefield.
 */
export const SHADOW: CardScript = {
  name: "Shadow",
  abilities: [
    {
      id: "enterReadyAtBattlefield",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true, playedTo: "battlefield" },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
    {
      id: "stunAttackerHere",
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { energy: 1, power: ["A"], exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", attacking: true, location: "here" },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "stun", target: { bound: "enemy" } },
        ],
      },
    },
  ],
};
