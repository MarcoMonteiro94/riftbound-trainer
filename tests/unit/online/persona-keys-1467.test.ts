/**
 * #1467: mexer no catálogo não pode mudar chaves nem decisões de medição. Os
 * valores esperados foram gravados antes da mudança. #1476: as chaves levam os
 * pesos da versão, que ganharam termos de estilo; os resultados não mudaram.
 * #1489: os resultados mudaram com a heurística (erro plausível, Equip, Arise!); as chaves não.
 * #1524: a terceira persona passou de Diana para Vex: muda o deck na chave e o resultado.
 * #1540: gatilhos de "quando você joga" entram na Chain depois da resolução (420.4.a); os
 * resultados de kuroz7 e EclipseMain mudaram, as chaves não.
 */

import { describe, expect, it } from "vitest";
import { catalogVersion, findPersona } from "@/server/online/personas";
import {
  measurementRoundId,
  playRulerGame,
  rulerGameKey,
  type RulerGameSpec,
} from "@/server/online/personas/ruler";

const IDS = ["kuroz7", "SandCastle", "EclipseMain"];

function spec(id: string): RulerGameSpec {
  const persona = findPersona(id)!;
  return {
    persona,
    version: catalogVersion(persona),
    player: "heuristic",
    rulerVersion: "r1-fixed",
    seed: 7,
    level: "facil",
    deckIndex: 0,
    pair: 0,
    personaSeat: "p1",
  };
}

describe("measurement keys and decisions (#1467)", () => {
  it("keeps the recorded game keys and results of three personas", () => {
    expect(IDS.map((id) => ({ key: rulerGameKey(spec(id)), result: playRulerGame(spec(id)) })))
      .toMatchInlineSnapshot(`
        [
          {
            "key": "r1-fixed|7|kuroz7|0|kennen-heart-of-the-tempest|heuristic|-|3cc2b79|facil|0|0|p1",
            "result": {
              "botPoints": 3,
              "error": null,
              "points": 8,
              "turns": 11,
              "won": true,
            },
          },
          {
            "key": "r1-fixed|7|SandCastle|0|reksai-void-burrower|heuristic|-|a029238c|facil|0|0|p1",
            "result": {
              "botPoints": 8,
              "error": null,
              "points": 6,
              "turns": 14,
              "won": false,
            },
          },
          {
            "key": "r1-fixed|7|EclipseMain|0|vex-gloomist|heuristic|-|7a2b652d|facil|0|0|p1",
            "result": {
              "botPoints": 6,
              "error": null,
              "points": 8,
              "turns": 15,
              "won": true,
            },
          },
        ]
      `);
    expect(
      measurementRoundId({
        rulerVersion: "r1-fixed",
        pairs: 2,
        player: "heuristic",
        personas: IDS.map((personaId) => ({ personaId, version: 0 })),
      }),
    ).toMatchInlineSnapshot(`"m-bbe72f5c989c77df"`);
  }, 60_000);
});
