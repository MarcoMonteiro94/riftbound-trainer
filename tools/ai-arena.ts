import { parseArgs } from "node:util";
import { z } from "zod";
import {
  createArenaBot,
  createTurnPlanner,
  heuristicBot,
  isArenaLevel,
  playMatch,
  poolFromConfig,
  randomBot,
  TURN_PLANNER_BUDGETS,
  type ArenaLevel,
  type Bot,
} from "@/lib/sim/ai";
import {
  TOURNAMENT_DECKS,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
} from "@/lib/sim/cards/decks/tournament-decks";
import { catalogDeckPool, catalogMatch } from "@/lib/sim/cards/decks/catalog-decks";
import type { GameConfigInput } from "@/lib/sim/engine";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";

const maxSteps = 2_000;
const spec = z
  .string()
  .refine(
    (value) =>
      value === "heuristic" ||
      value === "random" ||
      value === "planner" ||
      (/^planner:\d+$/.test(value) && Number(value.slice(8)) >= 1) ||
      (/^level:/.test(value) && isArenaLevel(value.slice(6))),
    "expected heuristic, random, planner[:budget] or level:<facil|normal|dificil|mestre|mestre-classic>",
  );
const schema = z.object({
  p1: spec,
  p2: spec,
  games: z.coerce.number().int().min(1),
  seed: z.coerce.number().int(),
});

/** Tempo por jogada de um bot (a arena roda fora das camadas puras: o relógio é daqui). */
class Timing {
  readonly samples: number[] = [];
  readonly simulated: number[] = [];

  add(ms: number) {
    this.samples.push(ms);
  }

  addSimulated(count: number) {
    this.simulated.push(count);
  }

  quantile(q: number): number {
    return quantile(this.samples, q);
  }

  simulatedQuantile(q: number): number {
    return quantile(this.simulated, q);
  }
}

function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * q) - 1);
  return sorted[Math.max(0, index)]!;
}

function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function wilson(wins: number, games: number): readonly [number, number] {
  if (games === 0) return [0, 0];
  const z = 1.959963984540054;
  const p = wins / games;
  const denom = 1 + (z * z) / games;
  const centre = (p + (z * z) / (2 * games)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / games + (z * z) / (4 * games * games))) / denom;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

type DeckPool = "synthetic" | "catalog" | "tournament";

function makeBot(
  name: string,
  config: GameConfigInput,
  defs: typeof DECK_DEFS,
  seed: number,
  timing: Timing,
  plannerOverrides: Partial<Parameters<typeof createTurnPlanner>[0]> = {},
): Bot {
  let bot: Bot;
  let simulated = false;
  if (name === "heuristic") bot = heuristicBot;
  else if (name === "random") bot = randomBot;
  else if (name === "planner" || name.startsWith("planner:")) {
    const budget = name === "planner" ? TURN_PLANNER_BUDGETS.medium : Number(name.slice(8));
    const planner = createTurnPlanner({
      pool: poolFromConfig(config),
      defs,
      budget,
      ...plannerOverrides,
    });
    bot = planner;
    simulated = true;
  } else {
    // `level:mestre` é o Master do Play vs Bot (planejador); o anterior é
    // `level:mestre-classic`.
    bot = createArenaBot(name.slice(6) as ArenaLevel, seed, {
      pool: poolFromConfig(config),
      defs,
      // A arena mede o mesmo teto de tempo que o worker aplica em produção.
      now: () => performance.now(),
    });
    simulated = "lastDecision" in bot;
  }
  return {
    name: bot.name,
    choose(input) {
      const start = performance.now();
      const intent = bot.choose(input);
      timing.add(performance.now() - start);
      if (simulated && "lastDecision" in bot) {
        const decision = (
          bot as { lastDecision(): { simulatedPlays: number } | null }
        ).lastDecision();
        if (decision !== null) timing.addSimulated(decision.simulatedPlays);
      }
      return intent;
    },
  };
}

function main() {
  // pnpm may forward the separator from `pnpm ai:arena -- ...`.
  const args = process.argv.slice(2);
  const { values } = parseArgs({
    args: args[0] === "--" ? args.slice(1) : args,
    options: {
      p1: { type: "string", default: "heuristic" },
      p2: { type: "string", default: "random" },
      games: { type: "string", default: "200" },
      seed: { type: "string", default: "1" },
      // Troca os assentos nas partidas ímpares: tira a vantagem de quem começa.
      alternate: { type: "boolean", default: false },
      // `synthetic` usa os decks sintéticos de sempre; `catalog` gera decks
      // legais reais do catálogo a partir da seed; `tournament` usa os decks de
      // torneio versionados.
      "deck-pool": { type: "string", default: "synthetic" },
      // `mirror` dá o mesmo deck aos dois lados (nas mesmas seeds dos dois bots).
      mirror: { type: "boolean", default: false },
      // Ajustes do planejador (nota, K, feixe e planos com resposta do oponente).
      "planner-candidates": { type: "string", default: "" },
      "planner-beam-width": { type: "string", default: "" },
      "planner-response-plans": { type: "string", default: "" },
      "planner-switch-margin": { type: "string", default: "" },
      "planner-weights": { type: "string", default: "" },
    },
  });
  const { p1, p2, games, seed } = schema.parse(values);
  const deckPool: DeckPool = z
    .enum(["synthetic", "catalog", "tournament"])
    .parse(values["deck-pool"]);
  if (values.mirror && deckPool === "synthetic") {
    throw new Error("--mirror requires --deck-pool=catalog or --deck-pool=tournament");
  }
  const catalogPool = deckPool === "catalog" ? catalogDeckPool(seed) : [];
  const plannerOverrides = {
    ...(values["planner-candidates"] === ""
      ? {}
      : { candidates: Number(values["planner-candidates"]) }),
    ...(values["planner-beam-width"] === ""
      ? {}
      : { beamWidth: Number(values["planner-beam-width"]) }),
    ...(values["planner-response-plans"] === ""
      ? {}
      : { responsePlans: Number(values["planner-response-plans"]) }),
    ...(values["planner-switch-margin"] === ""
      ? {}
      : { switchMargin: Number(values["planner-switch-margin"]) }),
    ...(values["planner-weights"] === "" ? {} : { weights: JSON.parse(values["planner-weights"]) }),
  };
  const wins = { p1: 0, p2: 0 };
  const timing = { p1: new Timing(), p2: new Timing() };
  let unfinished = 0;
  let steps = 0;
  let turns = 0;
  for (let i = 0; i < games; i++) {
    const matchSeed = (seed + i) | 0;
    let config: ReturnType<typeof duelConfigF2>;
    let defs: typeof DECK_DEFS;
    if (deckPool === "catalog") {
      const size = catalogPool.length;
      const firstIndex = (seed + i) % size;
      if (values.mirror) {
        const deck = catalogPool[firstIndex]!;
        config = {
          seed: matchSeed,
          mode: "duel",
          players: { p1: deck.config, p2: deck.config },
        } as ReturnType<typeof duelConfigF2>;
        defs = deck.defs;
      } else {
        const secondIndex = (firstIndex + 1 + ((seed + i) % (size - 1))) % size;
        const match = catalogMatch(matchSeed, catalogPool[firstIndex]!, catalogPool[secondIndex]!);
        config = match.config;
        defs = match.defs;
      }
    } else if (deckPool === "tournament") {
      const size = TOURNAMENT_DECKS.length;
      const firstIndex = (seed + i) % size;
      const first = TOURNAMENT_DECKS[firstIndex]!;
      const firstConfig = tournamentDeckConfig(first);
      if (values.mirror) {
        config = {
          seed: matchSeed,
          mode: "duel",
          players: { p1: firstConfig, p2: firstConfig },
        } as ReturnType<typeof duelConfigF2>;
        defs = tournamentDeckDefinitions(first);
      } else {
        const secondIndex = (firstIndex + 1 + ((seed + i) % (size - 1))) % size;
        const second = TOURNAMENT_DECKS[secondIndex]!;
        config = {
          seed: matchSeed,
          mode: "duel",
          players: { p1: firstConfig, p2: tournamentDeckConfig(second) },
        } as ReturnType<typeof duelConfigF2>;
        defs = { ...tournamentDeckDefinitions(first), ...tournamentDeckDefinitions(second) };
      }
    } else {
      config = duelConfigF2(matchSeed);
      defs = DECK_DEFS;
    }
    // `first` é o bot do `--p1`; com `--alternate` ele joga de p2 nas partidas ímpares.
    const firstSeat = values.alternate && i % 2 === 1 ? "p2" : "p1";
    const secondSeat = firstSeat === "p1" ? "p2" : "p1";
    const bots = {
      [firstSeat]: makeBot(p1, config, defs, matchSeed, timing.p1, plannerOverrides),
      [secondSeat]: makeBot(p2, config, defs, matchSeed, timing.p2, plannerOverrides),
    } as Record<"p1" | "p2", Bot>;
    const result = playMatch(config, defs, bots, { maxSteps, botSeed: matchSeed });
    if (result.winner) wins[result.winner === firstSeat ? "p1" : "p2"]++;
    else unfinished++;
    steps += result.steps;
    turns += result.state.turn.number;
  }
  const rate = (count: number) => {
    const [low, high] = wilson(count, games);
    return `${((count / games) * 100).toFixed(1)}% (${count}/${games}; 95% CI ${(low * 100).toFixed(1)}–${(high * 100).toFixed(1)}%)`;
  };
  const timeLine = (label: string, t: Timing) => {
    const avg = average(t.samples);
    return `${label}: p50 ${t.quantile(0.5).toFixed(1)} ms, p95 ${t.quantile(0.95).toFixed(1)} ms, avg ${avg.toFixed(1)} ms (${t.samples.length} moves)`;
  };
  const simulatedLine = (label: string, t: Timing) => {
    if (t.simulated.length === 0) return "";
    const avg = average(t.simulated);
    return `\nSimulated plays ${label}: p50 ${t.simulatedQuantile(0.5).toFixed(0)}, p95 ${t.simulatedQuantile(0.95).toFixed(0)}, avg ${avg.toFixed(1)} (${t.simulated.length} decisions)`;
  };
  console.log(`Deck pool: ${deckPool}${values.mirror ? " (mirror)" : ""}`);
  console.log(`Player 1 (${p1}) win rate: ${rate(wins.p1)}`);
  console.log(`Player 2 (${p2}) win rate: ${rate(wins.p2)}`);
  console.log(`Unfinished: ${rate(unfinished)} (limit: ${maxSteps} actions per match)`);
  console.log(
    `Average match length: ${(turns / games).toFixed(1)} turns, ${(steps / games).toFixed(1)} actions`,
  );
  console.log(`Move time Player 1 (${p1}): ${timeLine("ms", timing.p1)}`);
  console.log(`Move time Player 2 (${p2}): ${timeLine("ms", timing.p2)}`);
  console.log(
    simulatedLine(`Player 1 (${p1})`, timing.p1) + simulatedLine(`Player 2 (${p2})`, timing.p2),
  );
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
