/**
 * #1318: aprendizado no modo rápido. As regras de aceite usam partidas de
 * mentira (`play`); o determinismo e a diferença de estilo, partidas de
 * verdade com o planejador, cortadas cedo.
 */
import { describe, expect, it } from "vitest";
import {
  baselineWeights,
  catalogProfile,
  findPersona,
  heuristicPersonaPlayer,
  openPersonaBrain,
  PERSONA_STYLES,
  PERSONA_WEIGHT_KEYS,
  PERSONAS,
  weightsWithinStyle,
  type Persona,
  type PersonaPlayer,
  type PersonaWeights,
} from "@/server/online/personas";
import { playPersonaFastMatch } from "@/server/online/personas/fast";
import {
  learnPersona,
  LEARNING_FUTILITY_PAIRS,
  playLearningGame,
  proposeVariation,
  testVariation,
  wilsonInterval,
  type LearningCache,
  type LearningGameResult,
  type LearningGameSpec,
  type LearningOptions,
  type ScreenResult,
} from "@/server/online/personas/learning";

const rusher = findPersona("kuroz7")!;
const opponent = findPersona("BrassBrawler")!;

const options = (
  play: (spec: LearningGameSpec) => LearningGameResult,
  extra: Partial<LearningOptions> = {},
): LearningOptions => ({
  tuneGames: 80,
  confirmGames: 80,
  seed: 1,
  play,
  // Sem partidas de verdade: o descarte barato sempre deixa passar.
  screen: () => ({ positions: 80, changed: 80 }),
  ...extra,
});

/** Resultado de mentira: as duas partidas do par sempre diferentes. */
function outcome(spec: LearningGameSpec, candidateWon: boolean): LearningGameResult {
  return { candidateWon, logHash: `${spec.phase}:${spec.pair}:${spec.candidateSeat}` };
}

function run(play: (spec: LearningGameSpec) => LearningGameResult) {
  const current = baselineWeights(rusher.styleId);
  return testVariation(
    rusher,
    rusher.tournamentDeckId,
    current,
    proposeVariation(rusher, current, 1, 0),
    0,
    options(play),
  );
}

describe("#1318 regra de aceite", () => {
  it("usa o IC95% de Wilson", () => {
    expect(wilsonInterval(0, 0)).toEqual({ low: 0, high: 1 });
    expect(wilsonInterval(26, 40).low).toBeLessThan(0.5);
    expect(wilsonInterval(27, 40).low).toBeGreaterThan(0.5);
  });

  it("aceita só quem vence no ajuste e de novo na confirmação", () => {
    const phases: string[] = [];
    const won = run((spec) => {
      phases.push(spec.phase);
      return outcome(spec, true);
    });
    expect(won).toMatchObject({ accepted: true, outcome: "accepted" });
    expect(won.confirm).toMatchObject({ games: 80, differingPairs: 40, pairsWon: 40 });
    expect(phases.filter((phase) => phase === "confirm")).toHaveLength(80);

    // Ganhou por sorte no ajuste: a confirmação barra.
    const lucky = run((spec) => outcome(spec, spec.phase === "tune" || spec.pair % 2 === 0));
    expect(lucky).toMatchObject({ accepted: false, outcome: "rejected-confirm" });

    // Metade dos pares decididos para cada lado não basta nem no ajuste.
    const even = run((spec) => outcome(spec, spec.pair % 2 === 0));
    expect(even).toMatchObject({ accepted: false, outcome: "rejected-tune", confirm: null });
  });

  it("larga cedo, sem aceitar, o que não decide pares ou é claramente pior", () => {
    // Cada par dá uma vitória para cada lado: nada a concluir.
    const same = run((spec) => outcome(spec, spec.candidateSeat === "p1"));
    expect(same).toMatchObject({ accepted: false, outcome: "too-few-differences" });
    expect(same.gamesMissing).toBeNull();
    const worse = run((spec) => outcome(spec, false));
    expect(worse).toMatchObject({ accepted: false, outcome: "clearly-worse" });
    expect(worse.tune.games).toBe(LEARNING_FUTILITY_PAIRS * 2);
  });

  it("joga com o orçamento pedido", () => {
    const budgets: (number | undefined)[] = [];
    const player: PersonaPlayer = {
      name: "spy",
      choose: heuristicPersonaPlayer.choose,
      open(persona, context) {
        budgets.push(context.budget);
        return openPersonaBrain(heuristicPersonaPlayer, persona, context);
      },
    };
    const weights = baselineWeights(rusher.styleId);
    playLearningGame(
      {
        persona: rusher,
        deckId: rusher.tournamentDeckId,
        current: weights,
        candidate: weights,
        errorRate: 0,
        seed: 3,
        round: 0,
        phase: "tune",
        pair: 0,
        candidateSeat: "p1",
        budget: 60,
      },
      player,
    );
    expect(budgets).toEqual([60, 60]);
  }, 30_000);

  it("não testa de novo o que já recusou contra os mesmos pesos", () => {
    const rejected = learnPersona(
      rusher,
      rusher.tournamentDeckId,
      baselineWeights(rusher.styleId),
      0,
      12,
      options((spec) => outcome(spec, false)),
    );
    const variations = rejected.results.map((result) => JSON.stringify(result.changes));
    expect(new Set(variations).size).toBe(12);
  });

  it("retoma do que já foi jogado sem repetir partidas", () => {
    const store = new Map<string, LearningGameResult>();
    const screens = new Map<string, ScreenResult>();
    const cache: LearningCache = {
      get: (key) => store.get(key),
      put: (key, value) => void store.set(key, value),
      getScreen: (key) => screens.get(key),
      putScreen: (key, value) => void screens.set(key, value),
    };
    let played = 0;
    const play = (spec: LearningGameSpec) => {
      played += 1;
      return outcome(spec, true);
    };
    const start = baselineWeights(rusher.styleId);
    let budget = 30;
    const cut = learnPersona(
      rusher,
      rusher.tournamentDeckId,
      start,
      0,
      2,
      options(play, { cache, shouldStop: () => budget-- <= 0 }),
    );
    expect(cut.results.at(-1)!.outcome).toBe("stopped");
    expect(cut.weights).toEqual(start);
    const full = learnPersona(
      rusher,
      rusher.tournamentDeckId,
      start,
      0,
      2,
      options(play, { cache }),
    );
    expect(full.results.map((result) => result.outcome)).toEqual(["accepted", "accepted"]);
    expect(played).toBe(2 * 160);
    const replayed = learnPersona(
      rusher,
      rusher.tournamentDeckId,
      start,
      0,
      2,
      options(play, { cache, shouldStop: () => true }),
    );
    expect(replayed).toEqual(full);
  });

  it("joga o mesmo par com o mesmo embaralho e é determinístico por seed", () => {
    const weights = baselineWeights(rusher.styleId);
    const spec: LearningGameSpec = {
      persona: rusher,
      deckId: rusher.tournamentDeckId,
      current: weights,
      candidate: weights,
      errorRate: 0.05,
      seed: 3,
      round: 0,
      phase: "tune",
      pair: 0,
      candidateSeat: "p1",
      budget: 120,
    };
    const first = playLearningGame(spec, heuristicPersonaPlayer);
    const mirrored = playLearningGame({ ...spec, candidateSeat: "p2" }, heuristicPersonaPlayer);
    expect(mirrored.logHash).toBe(first.logHash);
    expect(mirrored.candidateWon).toBe(!first.candidateWon);
    expect(playLearningGame(spec, heuristicPersonaPlayer)).toEqual(first);
    expect(
      playLearningGame({ ...spec, phase: "confirm" }, heuristicPersonaPlayer).logHash,
    ).not.toBe(first.logHash);
    // A heurística ignora os pesos do planejador, então só as seeds mudam o log.
    // Outra versão atual joga outras seeds: as que aprovaram uma não se repetem.
    const promoted = { ...weights, hand: weights.hand + 0.01 };
    expect(
      playLearningGame({ ...spec, current: promoted }, heuristicPersonaPlayer).logHash,
    ).not.toBe(first.logHash);
    // A variação testada não muda o embaralho.
    expect(playLearningGame({ ...spec, candidate: promoted }, heuristicPersonaPlayer).logHash).toBe(
      first.logHash,
    );
  }, 60_000);
});

/** Turnos jogados na comparação de estilos: as seeds usadas já divergiram. */
const OPENING_TURNS = 6;

/** A abertura de uma partida de `rusher` com os pesos dados, sem erro. */
function opening(weights: PersonaWeights, seed: number) {
  const result = playPersonaFastMatch({
    p1: rusher,
    p2: opponent,
    matchId: `diff:${seed}`,
    seed,
    deckIds: { p1: rusher.tournamentDeckId, p2: opponent.tournamentDeckId },
    profiles: {
      p1: { version: 1, weights, errorRate: 0 },
      p2: { ...catalogProfile(opponent), errorRate: 0 },
    },
    onStep: (_seat, _intent, state) => state.turn.number > OPENING_TURNS,
  });
  expect(result.error).toBeNull();
  return result.log;
}

describe("#1318 estilo depois do aprendizado", () => {
  /** Aprende várias rodadas aceitando só o que puxa para o estilo de `goal`. */
  function learnTowards(persona: Persona, goal: PersonaWeights): PersonaWeights {
    const distance = (weights: PersonaWeights) =>
      PERSONA_WEIGHT_KEYS.reduce((sum, key) => sum + Math.abs(weights[key] - goal[key]), 0);
    const towards = (spec: LearningGameSpec) =>
      outcome(spec, distance(spec.candidate) < distance(spec.current));
    return learnPersona(
      persona,
      persona.tournamentDeckId,
      baselineWeights(persona.styleId),
      0,
      80,
      options(towards),
    ).weights;
  }

  it("nunca sai da faixa, mesmo puxando todas as rodadas para um canto", () => {
    for (const persona of PERSONAS.slice(0, 8)) {
      const { ranges } = PERSONA_STYLES[persona.styleId];
      for (const corner of [0, 1] as const) {
        const goal = Object.fromEntries(
          PERSONA_WEIGHT_KEYS.map((key) => [key, ranges[key][corner] + (corner ? 100 : -100)]),
        ) as unknown as PersonaWeights;
        const learned = learnTowards(persona, goal);
        expect(weightsWithinStyle(persona.styleId, learned), persona.id).toBe(true);
        expect(learned).not.toEqual(baselineWeights(persona.styleId));
      }
    }
  });

  it("os pesos da versão 0 de estilos opostos mudam o jogo da mesma persona", () => {
    // Mesmo id e mesmo `style`: RNG e heurística iguais, só os pesos mudam. O
    // efeito é pequeno e não muda o turno do primeiro ataque (issue #1354).
    // #1473: a heurística baixa a unidade antes; a seed 5 deixou de divergir.
    const rushing = opening(baselineWeights("rusher"), 2);
    // Controle negativo: pesos iguais, partida igual.
    expect(opening(baselineWeights("rusher"), 2)).toEqual(rushing);
    expect(opening(baselineWeights("saver"), 2)).not.toEqual(rushing);
    expect(opening(baselineWeights("saver"), 7)).not.toEqual(opening(baselineWeights("rusher"), 7));
    // Cinco partidas com o planejador: folga para o runner do CI.
  }, 240_000);
});
