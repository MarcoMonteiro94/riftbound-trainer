/**
 * #1467: mexer no catálogo não pode mudar chaves nem decisões de medição. Os
 * valores esperados foram gravados antes da mudança.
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
            "key": "r1-fixed|7|kuroz7|0|kennen-heart-of-the-tempest|heuristic|-|b5e20440|facil|0|0|p1",
            "result": {
              "botPoints": 6,
              "error": null,
              "points": 8,
              "turns": 13,
              "won": true,
            },
          },
          {
            "key": "r1-fixed|7|SandCastle|0|reksai-void-burrower|heuristic|-|4c6e2867|facil|0|0|p1",
            "result": {
              "botPoints": 8,
              "error": null,
              "points": 5,
              "turns": 17,
              "won": false,
            },
          },
          {
            "key": "r1-fixed|7|EclipseMain|0|diana-scorn-of-the-moon|heuristic|-|9852b9a1|facil|0|0|p1",
            "result": {
              "botPoints": 8,
              "error": null,
              "points": 5,
              "turns": 18,
              "won": false,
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
