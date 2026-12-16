import type { CardScript } from "../schema";

/**
 * "Players ignore [Deflect] while paying for spells and abilities choosing
 * something here." Both players' spells and abilities that chose a target at
 * this battlefield ignore its Deflect cost (809.1.c).
 */
export const HEISHO_SHELL_OF_THE_WORLD: CardScript = {
  name: "Heisho, Shell of the World",
  abilities: [
    {
      id: "ignoreDeflectHere",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            appliesTo: "any",
            choosesTarget: { location: "here" },
            ignoreDeflect: true,
          },
          duration: "whileSourceOnBoard",
        },
        {
          affects: { player: "opponent" },
          op: {
            kind: "modifyCost",
            appliesTo: "any",
            choosesTarget: { location: "here" },
            ignoreDeflect: true,
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
