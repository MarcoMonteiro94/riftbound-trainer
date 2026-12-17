import type { CardScript } from "../schema";

/**
 * "During a showdown where you or an ally [United], each spell and ability you
 * play has [Repeat] :rb_energy_2::rb_rune_rainbow:." The `united` condition
 * reads the seats that began the Showdown with 2+ units at its battlefield
 * (1v1: only "you"). The grant covers the spells in your hand, which is where
 * [Repeat]'s optional additional cost is offered; the engine has no Repeat for
 * abilities, so the "and ability" half is not modeled.
 */
export const LUX_LIGHT_OF_DEMACIA: CardScript = {
  name: "Lux - Light of Demacia",
  abilities: [
    {
      id: "unitedSpellsRepeat",
      kind: "passive",
      condition: { kind: "united", whose: "you" },
      effects: [
        {
          affects: { type: "spell", controller: "friendly", zone: "hand" },
          op: {
            kind: "grantKeyword",
            keyword: { id: "repeat", value: { energy: 2, power: ["A"] } },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
