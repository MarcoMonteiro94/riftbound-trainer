/**
 * #1318: estilo fixo, versões, prática e troca de deck (sem jogar partidas).
 */
import { describe, expect, it } from "vitest";
import { TOURNAMENT_DECKS, findTournamentDeck, isLegal } from "@/lib/sim/cards";
import type { LegendResult, PersonaMatchSample } from "@/lib/sim/online";
import {
  baselineWeights,
  catalogVersion,
  clampWeights,
  compatibleDecks,
  countPersonaDecks,
  currentVersion,
  decideDeckSwitch,
  DECK_SWITCH_MIN_GAMES,
  findPersona,
  isCompatibleDeck,
  nextVersion,
  PERSONA_HISTORY_LIMIT,
  PERSONA_STYLE_IDS,
  PERSONA_STYLES,
  PERSONAS,
  personaDeckList,
  personaErrorRate,
  personaPracticeError,
  personaSkillErrorRate,
  personaSlips,
  PRACTICE_GAMES,
  rollbackVersion,
  weightsWithinStyle,
  type Persona,
} from "@/server/online/personas";

const NOW = Date.UTC(2026, 11, 22);

/** Sem corte nem limite por deck (#1479): aqui vale só a regra da #1318. */
const OPEN = { since: 0, deckCounts: countPersonaDecks({}) };

/** Legend com que `persona` começa. */
function catalogLegend(persona: Persona): string {
  return findTournamentDeck(persona.tournamentDeckId)!.legend;
}

/** `n` derrotas seguidas com a Legend, da mais nova à mais antiga. */
function losses(legend: string, n: number): PersonaMatchSample[] {
  return Array.from({ length: n }, (_, i) => ({
    legend,
    won: false,
    finishedAt: NOW + (n - i) * 60_000,
  }));
}

/** Estatísticas em que todas as Legends compatíveis ganham mais que a atual. */
function metaAgainst(persona: Persona): LegendResult[] {
  return compatibleDecks(persona.styleId).map((deck) => ({
    legend: deck.legend,
    games: 40,
    wins: deck.id === persona.tournamentDeckId ? 12 : 30,
  }));
}

describe("#1318 estilos", () => {
  it("dá a cada persona um estilo com faixas, um deck compatível e uma fidelidade", () => {
    for (const persona of PERSONAS) {
      expect(PERSONA_STYLE_IDS, persona.id).toContain(persona.styleId);
      expect(persona.loyalty, persona.id).toBeGreaterThanOrEqual(0);
      expect(persona.loyalty, persona.id).toBeLessThanOrEqual(1);
      expect(isCompatibleDeck(persona.styleId, persona.tournamentDeckId), persona.id).toBe(true);
      expect(weightsWithinStyle(persona.styleId, baselineWeights(persona.styleId))).toBe(true);
    }
    for (const styleId of PERSONA_STYLE_IDS) {
      expect(
        PERSONAS.some((persona) => persona.styleId === styleId),
        styleId,
      ).toBe(true);
      expect(compatibleDecks(styleId).length).toBeGreaterThanOrEqual(2);
      expect(compatibleDecks(styleId)).toHaveLength(PERSONA_STYLES[styleId].legends.length);
    }
  });

  it("só tem decks de torneio legais", () => {
    for (const persona of PERSONAS) {
      for (const deck of compatibleDecks(persona.styleId)) {
        expect(TOURNAMENT_DECKS).toContain(deck);
        expect(isLegal(personaDeckList(persona, deck.id)), deck.id).toBe(true);
      }
    }
  });

  it("prende os pesos na faixa do estilo", () => {
    for (const styleId of PERSONA_STYLE_IDS) {
      const wild = clampWeights(styleId, { point: 999, hold: -5, unit: Number.NaN });
      expect(weightsWithinStyle(styleId, wild)).toBe(true);
      expect(wild.point).toBe(PERSONA_STYLES[styleId].ranges.point[1]);
      expect(wild.hold).toBe(PERSONA_STYLES[styleId].ranges.hold[0]);
      expect(wild.unit).toBe(baselineWeights(styleId).unit);
    }
  });
});

describe("#1318 versões", () => {
  const persona = findPersona("TempoBlade")!;

  it("usa o catálogo sem registro e nunca aceita deck fora do estilo", () => {
    expect(currentVersion(persona, [])).toEqual(catalogVersion(persona));
    const tampered = currentVersion(persona, [
      {
        personaId: persona.id,
        version: 1,
        weights: { point: 500 },
        deckId: "not-a-deck",
        reason: "x",
        previousVersion: 0,
        createdAt: NOW,
      },
    ]);
    expect(tampered.deckId).toBe(persona.tournamentDeckId);
    expect(weightsWithinStyle(persona.styleId, tampered.weights)).toBe(true);
    const outside = TOURNAMENT_DECKS.find((d) => !isCompatibleDeck(persona.styleId, d.id))!;
    expect(() =>
      nextVersion(persona, catalogVersion(persona), { deckId: outside.id, reason: "x" }, NOW),
    ).toThrow(/does not fit/);
  });

  it("guarda data, motivo e anterior, e volta versão a versão", () => {
    const base = catalogVersion(persona);
    const other = compatibleDecks(persona.styleId).find((d) => d.id !== base.deckId)!;
    const one = nextVersion(persona, base, { deckId: other.id, reason: "deck change" }, NOW);
    expect(one).toMatchObject({
      version: 1,
      previousVersion: 0,
      reason: "deck change",
      createdAt: NOW,
      deckId: other.id,
    });
    const records = [one];
    const two = nextVersion(
      persona,
      currentVersion(persona, records),
      { weights: { ...base.weights, hand: 0.4 }, reason: "learning" },
      NOW + 1,
    );
    records.push(two);
    expect(currentVersion(persona, records)).toMatchObject({ version: 2, deckId: other.id });

    const back = rollbackVersion(persona, records, NOW + 2)!;
    expect(back).toMatchObject({ version: 3, deckId: one.deckId, weights: one.weights });
    records.push(back);
    const again = rollbackVersion(persona, records, NOW + 3)!;
    expect(again).toMatchObject({ version: 4, deckId: base.deckId, weights: base.weights });
    records.push(again);
    expect(rollbackVersion(persona, [], NOW)).toBeNull();
  });
});

describe("#1318 prática", () => {
  it("começa com mais erro num deck novo e cai com as partidas", () => {
    let previous = Number.POSITIVE_INFINITY;
    for (let games = 0; games <= PRACTICE_GAMES; games += 1) {
      const error = personaPracticeError(games);
      expect(error).toBeLessThanOrEqual(previous);
      previous = error;
    }
    expect(personaPracticeError(0)).toBeGreaterThan(0);
    expect(personaPracticeError(PRACTICE_GAMES)).toBe(0);
    for (const persona of PERSONAS) {
      expect(personaErrorRate(persona, 0)).toBeGreaterThan(personaErrorRate(persona, 10));
      expect(personaErrorRate(persona, PRACTICE_GAMES)).toBe(personaSkillErrorRate(persona));
    }
  });
});

describe("#1318 erro por jogada", () => {
  it("erra na taxa certa também logo depois de um erro (sem rajada)", () => {
    const rate = 0.108;
    const games = 500;
    let moves = 0;
    let slips = 0;
    let afterSlip = 0;
    let slipsAfterSlip = 0;
    let cleanGames = 0;
    for (let game = 0; game < games; game += 1) {
      let previous = false;
      let any = false;
      for (let seq = 0; seq < 120; seq += 1) {
        const slip = personaSlips("kuroz7", `match-${game}`, "p1", seq, rate);
        moves += 1;
        if (slip) slips += 1;
        if (previous) {
          afterSlip += 1;
          if (slip) slipsAfterSlip += 1;
        }
        previous = slip;
        any ||= slip;
      }
      if (!any) cleanGames += 1;
    }
    expect(slips / moves).toBeCloseTo(rate, 2);
    expect(Math.abs(slipsAfterSlip / afterSlip - rate)).toBeLessThan(0.02);
    expect(cleanGames / games).toBeLessThan(0.01);
  });
});

describe("#1318 troca de deck", () => {
  const restless = findPersona("IoniaOrBust")!;

  /** Primeiro tamanho de histórico em que o sorteio decide trocar. */
  function firstSwitch(persona: Persona) {
    for (let n = DECK_SWITCH_MIN_GAMES; n < 80; n += 1) {
      const decision = decideDeckSwitch({
        ...OPEN,
        persona,
        currentDeckId: persona.tournamentDeckId,
        samples: losses(catalogLegend(persona), n),
        meta: metaAgainst(persona),
      });
      if (decision !== null) return { decision, games: n };
    }
    return null;
  }

  it("troca uma persona perdendo, para uma Legend compatível que ganha mais, com o motivo", () => {
    const found = firstSwitch(restless)!;
    expect(found).not.toBeNull();
    expect(found.decision.deckId).not.toBe(restless.tournamentDeckId);
    expect(isCompatibleDeck(restless.styleId, found.decision.deckId)).toBe(true);
    expect(found.decision.reason).toMatch(/^deck change: won 0 of \d+ with .+ is winning 75%/);
  });

  it("só escolhe decks de torneio compatíveis, qualquer que seja a estatística", () => {
    const everything: LegendResult[] = TOURNAMENT_DECKS.map((deck, i) => ({
      legend: deck.legend,
      games: 100,
      wins: 50 + i * 6,
    }));
    let switches = 0;
    for (const persona of PERSONAS) {
      for (let n = DECK_SWITCH_MIN_GAMES; n < 60; n += 1) {
        const decision = decideDeckSwitch({
          ...OPEN,
          persona,
          currentDeckId: persona.tournamentDeckId,
          samples: losses(catalogLegend(persona), n),
          meta: everything,
        });
        if (decision === null) continue;
        switches += 1;
        expect(isCompatibleDeck(persona.styleId, decision.deckId), persona.id).toBe(true);
        expect(findTournamentDeck(decision.deckId)).toBeDefined();
      }
    }
    expect(switches).toBeGreaterThan(0);
  });

  it("continua sorteando depois que o histórico lido chega ao limite", () => {
    const legend = catalogLegend(restless);
    const meta = metaAgainst(restless);
    let switched = 0;
    for (let played = 0; played < 200; played += 1) {
      // Sempre `PERSONA_HISTORY_LIMIT` partidas; só a mais recente muda.
      const samples = Array.from({ length: PERSONA_HISTORY_LIMIT }, (_, i) => ({
        legend,
        won: false,
        finishedAt: NOW + (played - i) * 60_000,
      }));
      const input = {
        ...OPEN,
        persona: restless,
        currentDeckId: restless.tournamentDeckId,
        samples,
        meta,
      };
      if (decideDeckSwitch(input) !== null) switched += 1;
    }
    expect(switched).toBeGreaterThan(0);
    expect(switched).toBeLessThan(200);
  });

  it("não troca cedo, sem nada melhor nas Estatísticas, nem quem é fiel", () => {
    const base = {
      ...OPEN,
      persona: restless,
      currentDeckId: restless.tournamentDeckId,
      samples: losses(catalogLegend(restless), DECK_SWITCH_MIN_GAMES - 1),
      meta: metaAgainst(restless),
    };
    expect(decideDeckSwitch(base)).toBeNull();
    expect(
      decideDeckSwitch({ ...base, samples: losses(catalogLegend(restless), 40), meta: [] }),
    ).toBeNull();
    const faithful = { ...restless, loyalty: 1 };
    for (let n = DECK_SWITCH_MIN_GAMES; n < 80; n += 1) {
      expect(
        decideDeckSwitch({
          ...base,
          persona: faithful,
          samples: losses(catalogLegend(restless), n),
        }),
      ).toBeNull();
    }
  });
});
