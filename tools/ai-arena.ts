import { parseArgs } from "node:util";
import { z } from "zod";
import {
  createBot,
  heuristicBot,
  isBotLevel,
  playMatch,
  poolFromConfig,
  randomBot,
  type Bot,
} from "@/lib/sim/ai";
import { catalogDeckPool, catalogMatch } from "@/lib/sim/cards/decks/catalog-decks";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";

const maxSteps = 2_000;
const spec = z
  .string()
  .refine(
    (value) =>
      value === "heuristic" ||
      value === "random" ||
      (/^level:/.test(value) && isBotLevel(value.slice(6))),
    "expected heuristic, random or level:<facil|normal|dificil|mestre>",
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

  add(ms: number) {
    this.samples.push(ms);
  }

  quantile(q: number): number {
    if (this.samples.length === 0) return 0;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * q) - 1);
    return sorted[Math.max(0, index)]!;
  }
}

type DeckPool = "synthetic" | "catalog";

function makeBot(
  name: string,
  config: ReturnType<typeof duelConfigF2>,
  defs: typeof DECK_DEFS,
  seed: number,
  timing: Timing,
): Bot {
  let bot: Bot;
  if (name === "heuristic") bot = heuristicBot;
  else if (name === "random") bot = randomBot;
  else {
    bot = createBot(name.slice(6) as Parameters<typeof createBot>[0], seed, {
      pool: poolFromConfig(config),
      defs,
      // A arena mede o mesmo teto de tempo que o worker aplica em produção.
      now: () => performance.now(),
    });
  }
  return {
    name: bot.name,
    choose(input) {
      const start = performance.now();
      const intent = bot.choose(input);
      timing.add(performance.now() - start);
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
      // legais reais do catálogo a partir da seed.
      "deck-pool": { type: "string", default: "synthetic" },
    },
  });
  const { p1, p2, games, seed } = schema.parse(values);
  const deckPool: DeckPool = z.enum(["synthetic", "catalog"]).parse(values["deck-pool"]);
  const catalogPool = deckPool === "catalog" ? catalogDeckPool(seed) : [];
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
      const secondIndex = (firstIndex + 1 + ((seed + i) % (size - 1))) % size;
      const match = catalogMatch(matchSeed, catalogPool[firstIndex]!, catalogPool[secondIndex]!);
      config = match.config;
      defs = match.defs;
    } else {
      config = duelConfigF2(matchSeed);
      defs = DECK_DEFS;
    }
    // `first` é o bot do `--p1`; com `--alternate` ele joga de p2 nas partidas ímpares.
    const firstSeat = values.alternate && i % 2 === 1 ? "p2" : "p1";
    const secondSeat = firstSeat === "p1" ? "p2" : "p1";
    const bots = {
      [firstSeat]: makeBot(p1, config, defs, matchSeed, timing.p1),
      [secondSeat]: makeBot(p2, config, defs, matchSeed, timing.p2),
    } as Record<"p1" | "p2", Bot>;
    const result = playMatch(config, defs, bots, { maxSteps, botSeed: matchSeed });
    if (result.winner) wins[result.winner === firstSeat ? "p1" : "p2"]++;
    else unfinished++;
    steps += result.steps;
    turns += result.state.turn.number;
  }
  const rate = (count: number) => `${((count / games) * 100).toFixed(1)}% (${count}/${games})`;
  const timeLine = (label: string, t: Timing) => {
    const avg = t.samples.length
      ? t.samples.reduce((sum, ms) => sum + ms, 0) / t.samples.length
      : 0;
    return `${label}: p50 ${t.quantile(0.5).toFixed(1)} ms, p95 ${t.quantile(0.95).toFixed(1)} ms, avg ${avg.toFixed(1)} ms (${t.samples.length} moves)`;
  };
  console.log(`Deck pool: ${deckPool}`);
  console.log(`Player 1 (${p1}) win rate: ${rate(wins.p1)}`);
  console.log(`Player 2 (${p2}) win rate: ${rate(wins.p2)}`);
  console.log(`Unfinished: ${rate(unfinished)} (limit: ${maxSteps} actions per match)`);
  console.log(
    `Average match length: ${(turns / games).toFixed(1)} turns, ${(steps / games).toFixed(1)} actions`,
  );
  console.log(`Move time Player 1 (${p1}): ${timeLine("ms", timing.p1)}`);
  console.log(`Move time Player 2 (${p2}): ${timeLine("ms", timing.p2)}`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
