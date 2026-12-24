/**
 * #1476: cada estilo tem os seus próprios termos na nota do planejador, e as
 * versões gravadas antes deles continuam válidas.
 */
import { describe, expect, it } from "vitest";
import {
  baselineWeights,
  findPersona,
  PERSONA_STYLE_IDS,
  plannerWeightsOf,
  usableVersion,
  weightsWithinStyle,
  type PersonaStyleId,
} from "@/server/online/personas";

/** Termos ligados em cada estilo; os outros ficam em 0. */
const TRAITS: Readonly<Record<PersonaStyleId, readonly string[]>> = {
  rusher: ["pressure"],
  holder: ["caution", "guard"],
  saver: ["reserve", "caution"],
  gambler: ["risk"],
};
const TRAIT_KEYS = ["pressure", "reserve", "caution", "guard", "risk"] as const;

describe("#1476 termos de cada estilo", () => {
  it("liga só os termos do estilo, também nos pesos do planejador", () => {
    for (const styleId of PERSONA_STYLE_IDS) {
      const weights = plannerWeightsOf(baselineWeights(styleId));
      for (const key of TRAIT_KEYS) {
        if (TRAITS[styleId].includes(key))
          expect(weights[key], `${styleId} ${key}`).toBeGreaterThan(0);
        else expect(weights[key], `${styleId} ${key}`).toBe(0);
      }
    }
  });

  it("aceita uma versão gravada sem os pesos novos, mantendo os antigos", () => {
    const persona = findPersona("flickerfox")!;
    const stored = {
      point: 4,
      hold: 3.5,
      unit: 0.6,
      hand: 0.2,
      unusedEnergy: 0.05,
      response: 1.1,
      pressure: 0,
    };
    const version = usableVersion(persona, {
      personaId: persona.id,
      version: 3,
      weights: stored,
      deckId: persona.tournamentDeckId,
      reason: "old",
      previousVersion: 2,
      createdAt: 0,
    });
    expect(version.weights).toMatchObject(stored);
    expect(version.weights.reserve).toBe(baselineWeights("saver").reserve);
    expect(weightsWithinStyle("saver", version.weights)).toBe(true);
  });
});
