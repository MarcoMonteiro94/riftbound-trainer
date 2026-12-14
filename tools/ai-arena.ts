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
  ms = 0;
  moves = 0;
}

function makeBot(
  name: string,
  config: ReturnType<typeof duelConfigF2>,
  seed: number,
  timing: Timing,
): Bot {
  let bot: Bot;
  if (name === "heuristic") bot = heuristicBot;
  else if (name === "random") bot = randomBot;
  else {
    bot = createBot(name.slice(6) as Parameters<typeof createBot>[0], {
      seed,
      pool: poolFromConfig(config),
      defs: DECK_DEFS,
    });
  }
  return {
    name: bot.name,
    choose(input) {
      const start = performance.now();
      const intent = bot.choose(input);
      timing.ms += performance.now() - start;
      timing.moves++;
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
    },
  });
  const { p1, p2, games, seed } = schema.parse(values);
  const wins = { p1: 0, p2: 0 };
  const timing = { p1: new Timing(), p2: new Timing() };
  let unfinished = 0;
  let steps = 0;
  let turns = 0;
  for (let i = 0; i < games; i++) {
    const config = duelConfigF2((seed + i) | 0);
    // `first` é o bot do `--p1`; com `--alternate` ele joga de p2 nas partidas ímpares.
    const firstSeat = values.alternate && i % 2 === 1 ? "p2" : "p1";
    const secondSeat = firstSeat === "p1" ? "p2" : "p1";
    const bots = {
      [firstSeat]: makeBot(p1, config, seed + i, timing.p1),
      [secondSeat]: makeBot(p2, config, seed + i, timing.p2),
    } as Record<"p1" | "p2", Bot>;
    const result = playMatch(config, DECK_DEFS, bots, { maxSteps, botSeed: (seed + i) | 0 });
    if (result.winner) wins[result.winner === firstSeat ? "p1" : "p2"]++;
    else unfinished++;
    steps += result.steps;
    turns += result.state.turn.number;
  }
  const rate = (count: number) => `${((count / games) * 100).toFixed(1)}% (${count}/${games})`;
  const perMove = (t: Timing) => (t.moves ? (t.ms / t.moves).toFixed(1) : "-");
  console.log(`Player 1 (${p1}) win rate: ${rate(wins.p1)}`);
  console.log(`Player 2 (${p2}) win rate: ${rate(wins.p2)}`);
  console.log(`Unfinished: ${rate(unfinished)} (limit: ${maxSteps} actions per match)`);
  console.log(
    `Average match length: ${(turns / games).toFixed(1)} turns, ${(steps / games).toFixed(1)} actions`,
  );
  console.log(
    `Average time per move: Player 1 ${perMove(timing.p1)} ms, Player 2 ${perMove(timing.p2)} ms`,
  );
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
