/**
 * #1354: passo grande, descarte barato, teste de sinal nos pares diferentes,
 * controles positivo e nulo e o termo de pressão do estilo rusher.
 */
import { describe, expect, it } from "vitest";
import { createHeuristicBot } from "@/lib/sim/ai";
import { legalIntents } from "@/lib/sim/engine";
import {
  baselineWeights,
  clampWeights,
  findPersona,
  PERSONA_STYLE_IDS,
  PERSONA_STYLES,
  PERSONA_WEIGHT_KEYS,
  weightsWithinStyle,
  type PersonaPlayer,
  type PersonaWeights,
} from "@/server/online/personas";
import { deterministicDraw } from "@/server/online/personas/hash";
import {
  compareAttackTurns,
  createScreen,
  firstAttackTurn,
  gamesMissing,
  LEARNING_MIN_STEP,
  LEARNING_STEP,
  learningStep,
  passesScreen,
  playLearningGame,
  proposeVariation,
  realChoices,
  recordScreenPositions,
  testVariation,
  type LearningGameResult,
  type LearningGameSpec,
  type LearningOptions,
  type LearningSample,
} from "@/server/online/personas/learning";

const rusher = findPersona("kuroz7")!;
const saver = findPersona("flickerfox")!;
const current = baselineWeights(rusher.styleId);
const passing = () => ({ positions: 80, changed: 40 });

const options = (
  play: (spec: LearningGameSpec) => LearningGameResult,
  extra: Partial<LearningOptions> = {},
): LearningOptions => ({
  tuneGames: 400,
  confirmGames: 400,
  seed: 1,
  play,
  screen: passing,
  ...extra,
});

const result = (spec: LearningGameSpec, candidateWon: boolean): LearningGameResult => ({
  candidateWon,
  logHash: `${spec.seed}:${spec.round}:${spec.phase}:${spec.pair}:${spec.candidateSeat}`,
});

function testRound(round: number, o: LearningOptions) {
  return testVariation(
    rusher,
    rusher.tournamentDeckId,
    current,
    proposeVariation(rusher, current, o.seed, round),
    round,
    o,
  );
}

describe("#1354 passo da variação", () => {
  it("mexe em 1 ou 2 pesos, com meia faixa de passo, sem sair da faixa", () => {
    const sizes = new Set<number>();
    for (const styleId of PERSONA_STYLE_IDS) {
      const persona = { ...rusher, styleId };
      const start = baselineWeights(styleId);
      const { ranges } = PERSONA_STYLES[styleId];
      for (let round = 0; round < 60; round += 1) {
        const { changes, weights } = proposeVariation(persona, start, 1, round);
        sizes.add(changes.length);
        expect(weightsWithinStyle(styleId, weights)).toBe(true);
        expect(new Set(changes.map((change) => change.key)).size).toBe(changes.length);
        for (const { key, from, to } of changes) {
          const [min, max] = ranges[key];
          // Peso de faixa fechada num ponto (pressão fora do rusher) nunca é sorteado.
          expect(max).toBeGreaterThan(min);
          // Do meio da faixa, meia faixa de passo leva à borda.
          expect(Math.abs(to - from)).toBeCloseTo((max - min) * LEARNING_STEP, 2);
          expect(weights[key]).toBe(to);
        }
        for (const key of PERSONA_WEIGHT_KEYS) {
          if (!changes.some((change) => change.key === key)) expect(weights[key]).toBe(start[key]);
        }
      }
    }
    expect([...sizes].sort()).toEqual([1, 2]);
  });

  it("encolhe depois de uma aceitação ou de várias recusas, até um piso", () => {
    expect(learningStep(0, 0)).toBe(LEARNING_STEP);
    expect(learningStep(0, 3)).toBe(LEARNING_STEP);
    expect(learningStep(1, 0)).toBe(LEARNING_STEP / 2);
    expect(learningStep(0, 4)).toBe(LEARNING_STEP / 2);
    expect(learningStep(9, 40)).toBe(LEARNING_MIN_STEP);
  });

  it("deixa a pressão em 0 para quem não é rusher", () => {
    for (const styleId of ["holder", "saver", "gambler"] as const) {
      expect(baselineWeights(styleId).pressure).toBe(0);
      expect(clampWeights(styleId, { pressure: 5 }).pressure).toBe(0);
    }
    expect(baselineWeights("rusher").pressure).toBeGreaterThan(0);
  });
});

describe("#1354 descarte barato", () => {
  it("não joga nenhuma partida de quem muda menos de 5% das escolhas", () => {
    let played = 0;
    const discarded = testRound(
      0,
      options(
        (spec) => {
          played += 1;
          return result(spec, true);
        },
        { screen: () => ({ positions: 80, changed: 3 }) },
      ),
    );
    expect(discarded).toMatchObject({ outcome: "discarded", accepted: false });
    expect(played).toBe(0);
    expect(passesScreen({ positions: 80, changed: 4 })).toBe(true);
  });

  it("compara as escolhas em posições fixas: sem efeito, nada muda", () => {
    const deck = rusher.tournamentDeckId;
    const positions = recordScreenPositions(rusher, deck, 1, 12);
    expect(positions).toHaveLength(12);
    const again = recordScreenPositions(rusher, deck, 1, 12);
    expect(again.map((p) => [p.matchId, p.seat, p.state.seq])).toEqual(
      positions.map((p) => [p.matchId, p.seat, p.state.seq]),
    );
    // Toda posição gravada tem o que escolher.
    for (const p of positions) {
      expect(realChoices(legalIntents(p.state, p.seat, p.defs))).toBeGreaterThanOrEqual(2);
    }
    const screen = createScreen(1, 120, 12);
    expect(screen(rusher, deck, current, current)).toEqual({ positions: 12, changed: 0 });
    const reversed: PersonaWeights = { ...current, point: -20, hold: -20, unit: -5 };
    const effect = screen(rusher, deck, current, reversed);
    expect(passesScreen(effect)).toBe(true);
    expect(createScreen(1, 120, 12)(rusher, deck, current, reversed)).toEqual(effect);
  }, 120_000);
});

describe("#1354 teste de sinal nos pares diferentes", () => {
  it("ignora os pares empatados e exige 30 pares diferentes", () => {
    // 40 pares decididos pela variação em 200; o resto é 1 a 1.
    const some = testRound(
      0,
      options((spec) => result(spec, spec.pair % 5 === 0 || spec.candidateSeat === "p1")),
    );
    expect(some).toMatchObject({ outcome: "accepted" });
    expect(some.tune).toMatchObject({ pairs: 200, differingPairs: 40, pairsWon: 40 });
    // 240 vitórias em 400 (60%) com só 29 pares decididos: não aceita.
    const few = testRound(
      0,
      options((spec) => result(spec, spec.pair < 29 || spec.candidateSeat === "p1")),
    );
    expect(few).toMatchObject({ outcome: "too-few-differences", accepted: false });
  });

  it("diz quantas partidas faltariam", () => {
    const sample = (pairs: number, differingPairs: number, pairsWon: number): LearningSample => ({
      wins: 0,
      games: pairs * 2,
      unfinished: 0,
      pairs,
      identicalPairs: 0,
      differingPairs,
      pairsWon,
      interval: { low: 0, high: 1 },
    });
    // 10% dos pares diferem, todos para a variação: 30 pares diferentes pedem
    // 300 pares (600 partidas) no ajuste e outras 600 na confirmação.
    expect(gamesMissing(sample(100, 10, 10), null)).toBe(400 + 600);
    expect(gamesMissing(sample(100, 0, 0), null)).toBeNull();
    expect(gamesMissing(sample(100, 20, 10), null)).toBeNull();
  });
});

describe("#1354 controle nulo", () => {
  it("nunca aceita uma variação sem efeito em 200 rodadas simuladas", () => {
    let accepted = 0;
    for (let round = 0; round < 200; round += 1) {
      // Cada partida é cara ou coroa: a variação não tem efeito nenhum.
      const outcome = testRound(
        round,
        options((spec) => {
          const key = `${spec.round}:${spec.phase}:${spec.pair}:${spec.candidateSeat}`;
          return result(spec, deterministicDraw("null", key) < 0.5);
        }),
      );
      if (outcome.accepted) accepted += 1;
    }
    expect(accepted / 200).toBeLessThan(0.05);
  }, 60_000);

  it("descarta sem jogar uma variação que não muda escolha nenhuma", () => {
    const outcome = testVariation(
      rusher,
      rusher.tournamentDeckId,
      current,
      { changes: [{ key: "hand", from: current.hand, to: current.hand }], weights: current },
      0,
      { tuneGames: 400, confirmGames: 400, seed: 1, screen: createScreen(1, 120, 10) },
    );
    expect(outcome).toMatchObject({ outcome: "discarded", tune: { games: 0 } });
  }, 120_000);
});

describe("#1354 controle positivo", () => {
  it("vence uma versão enfraquecida de propósito e aceita a troca, no motor", () => {
    // A versão atual "enfraquecida" desiste da vez na maioria das chances; a
    // variação joga a heurística inteira. Partidas reais, pares espelhados.
    const player: PersonaPlayer = {
      name: "weakened",
      choose: () => {
        throw new Error("unused");
      },
      open(persona, context) {
        const weak = context.profile.weights.point < 0;
        const bot = createHeuristicBot(persona.style);
        return {
          *search(input) {
            const pass = input.legal.find((intent) => intent.type === "endTurn");
            const draw = deterministicDraw(context.matchId, `${input.seat}:${input.view.seq}`);
            return weak && pass !== undefined && draw < 0.9 ? pass : bot.choose(input);
          },
        };
      },
    };
    const weakened = { ...current, point: -1 };
    const outcome = testVariation(
      rusher,
      rusher.tournamentDeckId,
      weakened,
      { changes: [{ key: "point", from: -1, to: current.point }], weights: current },
      0,
      {
        // 33 pares por amostra: o enfraquecido perde quase todos.
        tuneGames: 66,
        confirmGames: 66,
        seed: 1,
        screen: passing,
        play: (spec) => playLearningGame(spec, player),
      },
    );
    expect(outcome).toMatchObject({ outcome: "accepted", accepted: true });
    expect(outcome.tune.differingPairs).toBeGreaterThanOrEqual(30);
    expect(outcome.confirm!.interval.low).toBeGreaterThan(0.5);
  }, 600_000);
});

describe("#1354 o rusher ataca antes do saver no mesmo deck", () => {
  it("resume os turnos pelo teste de sinal", () => {
    const summary = compareAttackTurns([
      [4, 6],
      [4, 8],
      [3, 3],
      [5, 4],
    ]);
    expect(summary).toMatchObject({ seeds: 4, firstEarlier: 2, secondEarlier: 1, ties: 1 });
  });

  it("antecipa o ataque nas seeds medidas, e é o termo de pressão que faz isso", () => {
    // Regressão de seeds que diferem; a estatística (200 seeds por oponente,
    // `--style-check=200`) está em docs/personas-learning-1354.md.
    expect(saver.styleId).toBe("saver");
    expect(saver.tournamentDeckId).toBe(rusher.tournamentDeckId);
    const rush = baselineWeights("rusher");
    const save = baselineWeights("saver");
    const foe = findPersona("RuneRush99")!;
    // #1473: a heurística passou a baixar a unidade antes, e a seed 1 deixou de divergir.
    const early = firstAttackTurn(rusher, rush, foe, 113);
    expect(early).toBeLessThan(firstAttackTurn(rusher, save, foe, 113));
    expect(firstAttackTurn(rusher, { ...rush, pressure: 0 }, foe, 113)).toBeGreaterThan(early);
    expect(firstAttackTurn(rusher, rush, foe, 113)).toBe(early);
  }, 240_000);
});
