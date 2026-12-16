import type { CardScript } from "../schema";

/**
 * "[Hunt 2] (When I conquer or hold, gain 2 XP.)
 * I can be played to an occupied battlefield if an enemy unit is alone there.
 * Friendly units can be played to an occupied battlefield if an enemy unit is
 * alone there."
 *
 * A primeira linha é uma permissão da própria carta (lida na mão e na Chain);
 * a segunda afeta o jogador, então só vale enquanto Arachnoid Horror está no
 * board. O filtro do destino usa `alone`, que lê "sozinho" no próprio
 * battlefield do destino (o inimigo não tem outra unidade sua ali).
 */
export const ARACHNOID_HORROR: CardScript = {
  name: "Arachnoid Horror",
  abilities: [
    {
      id: "playToBattlefieldWithEnemyAlone",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "permission",
            toLocation: "battlefield",
            types: ["unit"],
            battlefieldContains: { type: "unit", controller: "enemy", alone: true },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "friendlyUnitsPlayToBattlefieldWithEnemyAlone",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "permission",
            toLocation: "battlefield",
            types: ["unit"],
            battlefieldContains: { type: "unit", controller: "enemy", alone: true },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "hunt", value: 2 }],
};
