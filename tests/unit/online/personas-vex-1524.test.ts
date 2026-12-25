/**
 * #1524: uma persona que já existia passa a jogar de Vex. Não há persona nova
 * (nada a gravar em produção); o que o banco já tem dela continua valendo nos
 * pesos, e o deck antigo gravado não a segura fora da Vex.
 */
import { describe, expect, it } from "vitest";
import { findTournamentDeck } from "@/lib/sim/cards";
import {
  baselineWeights,
  catalogVersion,
  compatibleDecks,
  countPersonaDecks,
  currentVersion,
  decideDeckSwitch,
  PERSONAS,
  rollbackVersion,
} from "@/server/online/personas";
import { RULER_DECKS } from "@/server/online/personas/ruler";

const VEX = "vex-gloomist";
const DIANA = "diana-scorn-of-the-moon";

const moved = PERSONAS.filter((persona) => persona.tournamentDeckId === VEX);
const vex = moved[0]!;

const stored = (deckId: string, version = 1) => ({
  personaId: vex.id,
  version,
  weights: { ...baselineWeights(vex.styleId), hold: 6.9 },
  deckId,
  reason: "learned",
  previousVersion: version - 1,
  createdAt: 1,
});

describe("#1524 persona na Vex", () => {
  it("é uma só, veio da Diana e o estilo dela combina com a Vex", () => {
    expect(moved).toHaveLength(1);
    expect(vex.formerDeckId).toBe(DIANA);
    expect(vex.styleId).toBe("holder");
    expect(compatibleDecks(vex.styleId).map((deck) => deck.id)).toContain(VEX);
  });

  it("versão gravada com o deck antigo: mantém os pesos e joga de Vex", () => {
    const version = currentVersion(vex, [stored(DIANA)]);
    expect(version.deckId).toBe(VEX);
    expect(version.weights.hold).toBe(6.9);
    expect(countPersonaDecks({ [vex.id]: DIANA }).get(VEX)).toBe(1);
    expect(catalogVersion(vex).deckId).toBe(VEX);
  });

  it("voltar uma versão não devolve o deck antigo", () => {
    const rolled = rollbackVersion(vex, [stored(DIANA), stored(VEX, 2)], 9);
    expect(rolled?.deckId).toBe(VEX);
  });

  it("a troca de deck nunca a leva de volta ao deck antigo", () => {
    const legend = findTournamentDeck(VEX)!.legend;
    const decision = decideDeckSwitch({
      persona: { ...vex, loyalty: 0 },
      currentDeckId: VEX,
      samples: Array.from({ length: 20 }, (_, i) => ({ legend, won: false, finishedAt: 100 - i })),
      meta: [{ legend: findTournamentDeck(DIANA)!.legend, games: 40, wins: 40 }],
      deckCounts: new Map([[VEX, 3]]),
      since: 0,
    });
    expect(decision?.deckId).not.toBe(DIANA);
  });

  it("não muda a régua dos bots fixos, para o histórico continuar comparável", () => {
    expect(RULER_DECKS).toHaveLength(8);
    expect(RULER_DECKS.map((deck) => deck.id)).not.toContain(VEX);
  });
});
