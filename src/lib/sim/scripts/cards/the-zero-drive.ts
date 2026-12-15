import type { CardScript } from "../schema";

/**
 * "[Equip] :rb_energy_1::rb_rune_mind:. :rb_energy_3::rb_rune_mind:, Banish
 * this: Play all units banished with this, ignoring their costs. (Use only if
 * unattached.) +2 :rb_might: [Deathknell] — Banish me."
 *
 * The attached Effect Text grants the equipped unit "when I die, banish me",
 * linked to this Equipment (395). Units banished that way are read back by
 * the activated ability, which banishes this as its cost.
 */
export const THE_ZERO_DRIVE: CardScript = {
  name: "The Zero Drive",
  abilities: [
    {
      id: "playBanishedUnits",
      kind: "activated",
      cost: { energy: 3, power: ["mind"], banishSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "readLinked", linkId: "zeroDrive", bind: "units" },
          {
            kind: "repeat",
            times: { bound: "units" },
            step: {
              kind: "playCardFrom",
              from: "banishment",
              filter: { type: "unit", in: { bound: "units" } },
              cost: { ignore: { all: true } },
            },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "equip", value: { energy: 1, power: ["mind"] } }],
  mightBonus: 2,
  effectText: [
    {
      id: "deathknellBanish",
      kind: "triggered",
      trigger: { event: "unitKilled", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "banish", target: "self", bind: "banished" },
          { kind: "linkObjects", linkId: "zeroDrive", target: { bound: "banished" } },
        ],
      },
    },
  ],
};
