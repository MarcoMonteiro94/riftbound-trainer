import { parseArgs } from "node:util";
import { z } from "zod";
import { heuristicBot, playMatch, randomBot } from "@/lib/sim/ai";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";

const bots = { heuristic: heuristicBot, random: randomBot };
const maxSteps = 2_000;
const schema = z.object({
  p1: z.enum(["heuristic", "random"]),
  p2: z.enum(["heuristic", "random"]),
  games: z.coerce.number().int().min(1),
  seed: z.coerce.number().int(),
});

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
    },
  });
  const { p1, p2, games, seed } = schema.parse(values);
  const wins = { p1: 0, p2: 0 };
  let unfinished = 0;
  let steps = 0;
  let turns = 0;
  for (let i = 0; i < games; i++) {
    const result = playMatch(
      duelConfigF2((seed + i) | 0),
      DECK_DEFS,
      { p1: bots[p1], p2: bots[p2] },
      { maxSteps },
    );
    if (result.winner) wins[result.winner]++;
    else unfinished++;
    steps += result.steps;
    turns += result.state.turn.number;
  }
  const rate = (count: number) => `${((count / games) * 100).toFixed(1)}% (${count}/${games})`;
  console.log(`Player 1 (${p1}) win rate: ${rate(wins.p1)}`);
  console.log(`Player 2 (${p2}) win rate: ${rate(wins.p2)}`);
  console.log(`Unfinished: ${rate(unfinished)} (limit: ${maxSteps} actions per match)`);
  console.log(
    `Average match length: ${(turns / games).toFixed(1)} turns, ${(steps / games).toFixed(1)} actions`,
  );
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
