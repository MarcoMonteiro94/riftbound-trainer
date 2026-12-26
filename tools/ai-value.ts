/**
 * Treina a avaliação de posição do planejador (#1499) por auto-jogo.
 *
 *   pnpm ai:value gen --games=4000 --seed=5000000 --out=data.jsonl [--bot=heuristic|planner]
 *   pnpm ai:value train --data=data.jsonl[,mais.jsonl] --label="..." [--hidden=16] [--epochs=12]
 *
 * `gen` joga bot × bot e grava, por posição estável amostrada, o vencedor e os
 * traços de `valueFeatures` dos dois assentos. `train` ajusta o modelo pequeno de
 * `value.ts` (Adam, validação nas partidas com seed múltipla de 10) e escreve
 * `src/lib/sim/ai/value-weights.ts`. Tudo com seed: a mesma entrada dá o mesmo
 * resultado.
 */

import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import {
  botInput,
  botRng,
  createHeuristicBot,
  createTurnPlanner,
  PLANNER_STRENGTH,
  poolFromConfig,
  TURN_PLANNER_BUDGETS,
  type Bot,
} from "@/lib/sim/ai";
import { valueFeatures, type ValueModel } from "@/lib/sim/ai/value";
import {
  catalogDeckPool,
  STARTER_DECKS,
  starterDeckConfig,
  starterDefinitions,
  TOURNAMENT_DECKS,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
} from "@/lib/sim/cards";
import {
  applyIntent,
  createGame,
  DEFAULT_RULES,
  legalIntents,
  SEATS,
  type CardDefinitionMap,
  type GameConfigInput,
  type GameState,
  type Seat,
} from "@/lib/sim/engine";

const TRUSTED = { trusted: true } as const;

interface Deck {
  readonly config: GameConfigInput["players"]["p1"];
  readonly defs: CardDefinitionMap;
}

/** Os decks de torneio pesam três vezes: é neles que a força é medida. */
function decks(): Deck[] {
  const tournament = TOURNAMENT_DECKS.flatMap((deck) => {
    const entry = { config: tournamentDeckConfig(deck), defs: tournamentDeckDefinitions(deck) };
    return [entry, entry, entry];
  });
  const starters = STARTER_DECKS.map((deck) => ({
    config: starterDeckConfig(deck),
    defs: starterDefinitions(),
  }));
  return [...tournament, ...starters, ...catalogDeckPool(1, 40).slice(0, 16)];
}

function gen(games: number, seed0: number, source: "heuristic" | "planner", out: string): void {
  const all = decks();
  const noises = [0, 0, 4, 8];
  for (let game = 0; game < games; game++) {
    const seed = seed0 + game;
    let hash = (seed * 2654435761) >>> 0;
    const draw = (size: number) => (hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0) % size;
    const a = all[draw(all.length)]!;
    const b = all[draw(all.length)]!;
    const defs = { ...a.defs, ...b.defs };
    const config: GameConfigInput = {
      seed,
      mode: "duel",
      players: { p1: a.config, p2: b.config },
      setup: "interactive",
    };
    const bot = (): Bot =>
      source === "planner"
        ? createTurnPlanner({
            pool: poolFromConfig(config),
            defs,
            budget: TURN_PLANNER_BUDGETS.small,
            ...PLANNER_STRENGTH,
          })
        : createHeuristicBot(undefined, { noise: noises[draw(noises.length)]! });
    const bots = { p1: bot(), p2: bot() };
    const samples: { seat: Seat; features: number[] }[] = [];
    let state: GameState = createGame(config, defs, DEFAULT_RULES);
    try {
      for (let step = 0; step < 1500 && state.status.kind !== "finished"; step++) {
        const legal = {
          p1: legalIntents(state, "p1", defs, DEFAULT_RULES, TRUSTED),
          p2: legalIntents(state, "p2", defs, DEFAULT_RULES, TRUSTED),
        };
        const seat = SEATS.find((who) => legal[who].some((intent) => intent.type !== "concede"));
        if (!seat) break;
        const intent = bots[seat].choose(
          botInput(state, seat, defs, {
            rng: botRng(seed, seat, state.seq),
            rules: DEFAULT_RULES,
            legal: legal[seat],
          }),
        );
        const stable =
          state.turn.phase === "main" &&
          state.chain.items.length === 0 &&
          state.showdown === null &&
          state.pendingDecision === null &&
          !state.resolving;
        const own = stable && state.turn.turnPlayer === seat;
        if (own && (intent.type === "endTurn" || draw(4) === 0)) {
          for (const who of SEATS) {
            const features = valueFeatures(state, who, defs, DEFAULT_RULES);
            samples.push({ seat: who, features: features.map((x) => Math.round(x * 1000) / 1000) });
          }
        }
        state = applyIntent(state, intent, defs, DEFAULT_RULES, TRUSTED).state;
      }
    } catch (error) {
      process.stderr.write(`seed ${seed}: ${String(error).slice(0, 200)}\n`);
      continue;
    }
    if (state.status.kind !== "finished") continue;
    const { winner } = state.status;
    const rows = samples.map((sample) =>
      JSON.stringify([sample.seat === winner ? 1 : 0, seed, ...sample.features]),
    );
    if (rows.length > 0) appendFileSync(out, `${rows.join("\n")}\n`);
  }
}

/** Uma linha: venceu, seed, traços. */
type Row = readonly number[];

function fit(rows: Row[], hidden: number, epochs: number): ValueModel {
  const size = rows[0]!.length - 2;
  const train = rows.filter((row) => row[1]! % 10 !== 0);
  const valid = rows.filter((row) => row[1]! % 10 === 0);
  process.stdout.write(`rows ${rows.length}, train ${train.length}, valid ${valid.length}\n`);
  let seed = 12345;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4_294_967_296;
  // Parâmetros: linear (size + 1), camada escondida hidden × (size + 1), saída hidden.
  const hiddenAt = size + 1;
  const outputAt = hiddenAt + hidden * (size + 1);
  const count = outputAt + hidden;
  const w = new Float64Array(count);
  for (let i = hiddenAt; i < count; i++) w[i] = (random() - 0.5) * 0.4;
  const mean = new Float64Array(count);
  const variance = new Float64Array(count);
  const gradient = new Float64Array(count);
  const active = new Float64Array(hidden);
  const forward = (row: Row): number => {
    let z = w[size]!;
    for (let i = 0; i < size; i++) z += w[i]! * row[i + 2]!;
    for (let unit = 0; unit < hidden; unit++) {
      const base = hiddenAt + unit * (size + 1);
      let sum = w[base + size]!;
      for (let i = 0; i < size; i++) sum += w[base + i]! * row[i + 2]!;
      active[unit] = sum > 0 ? sum : 0;
      z += w[outputAt + unit]! * active[unit]!;
    }
    return z;
  };
  const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
  const loss = (set: Row[]) => {
    let total = 0;
    let hits = 0;
    for (const row of set) {
      const p = sigmoid(forward(row));
      total -= row[0] ? Math.log(p + 1e-12) : Math.log(1 - p + 1e-12);
      if (p > 0.5 === (row[0] === 1)) hits++;
    }
    return { loss: total / set.length, accuracy: hits / set.length };
  };
  const batch = 256;
  let step = 0;
  let best = Number.POSITIVE_INFINITY;
  let kept = Float64Array.from(w);
  for (let epoch = 0; epoch < epochs; epoch++) {
    for (let i = train.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [train[i], train[j]] = [train[j]!, train[i]!];
    }
    const rate = 0.01 * 0.8 ** epoch;
    for (let start = 0; start + batch <= train.length; start += batch) {
      gradient.fill(0);
      for (let k = start; k < start + batch; k++) {
        const row = train[k]!;
        const error = sigmoid(forward(row)) - row[0]!;
        for (let i = 0; i < size; i++) gradient[i]! += error * row[i + 2]!;
        gradient[size]! += error;
        for (let unit = 0; unit < hidden; unit++) {
          gradient[outputAt + unit]! += error * active[unit]!;
          if (active[unit]! <= 0) continue;
          const base = hiddenAt + unit * (size + 1);
          const down = error * w[outputAt + unit]!;
          for (let i = 0; i < size; i++) gradient[base + i]! += down * row[i + 2]!;
          gradient[base + size]! += down;
        }
      }
      step++;
      const c1 = 1 - 0.9 ** step;
      const c2 = 1 - 0.999 ** step;
      for (let i = 0; i < count; i++) {
        const g = gradient[i]! / batch + 1e-5 * w[i]!;
        mean[i] = 0.9 * mean[i]! + 0.1 * g;
        variance[i] = 0.999 * variance[i]! + 0.001 * g * g;
        w[i]! -= (rate * (mean[i]! / c1)) / (Math.sqrt(variance[i]! / c2) + 1e-8);
      }
    }
    const now = loss(valid);
    process.stdout.write(
      `epoch ${epoch}: valid loss ${now.loss.toFixed(4)} accuracy ${now.accuracy.toFixed(4)}\n`,
    );
    if (now.loss < best) {
      best = now.loss;
      kept = Float64Array.from(w);
    }
  }
  const round = (values: Float64Array) => Array.from(values, (x) => Math.round(x * 1e4) / 1e4);
  return {
    linear: round(kept.slice(0, hiddenAt)),
    hidden: Array.from({ length: hidden }, (_, unit) =>
      round(kept.slice(hiddenAt + unit * (size + 1), hiddenAt + (unit + 1) * (size + 1))),
    ),
    output: round(kept.slice(outputAt, count)),
  };
}

function weightsSource(model: ValueModel, label: string): string {
  const list = (values: readonly number[]) => `[${values.join(", ")}]`;
  return `// Gerado por \`tools/ai-value.ts\` (${label}). Não edite à mão.
import type { ValueModel } from "./value";

export const DEFAULT_VALUE_MODEL: ValueModel = Object.freeze({
  linear: ${list(model.linear)},
  hidden: [
${model.hidden.map((row) => `    ${list(row)},`).join("\n")}
  ],
  output: ${list(model.output)},
});
`;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    games: { type: "string" },
    seed: { type: "string" },
    out: { type: "string" },
    bot: { type: "string", default: "heuristic" },
    data: { type: "string" },
    hidden: { type: "string", default: "16" },
    epochs: { type: "string", default: "12" },
    label: { type: "string" },
  },
});
const whole = z.coerce.number().int().min(1);

if (positionals[0] === "gen") {
  const options = z
    .object({
      games: whole,
      seed: z.coerce.number().int(),
      out: z.string().min(1),
      bot: z.enum(["heuristic", "planner"]),
    })
    .parse(values);
  gen(options.games, options.seed, options.bot, options.out);
} else if (positionals[0] === "train") {
  const options = z
    .object({
      data: z.string().min(1),
      hidden: z.coerce.number().int().min(0),
      epochs: whole,
      label: z.string().min(1),
      out: z.string().default("src/lib/sim/ai/value-weights.ts"),
    })
    .parse(values);
  const rows = options.data.split(",").flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as number[]),
  );
  writeFileSync(
    options.out,
    weightsSource(fit(rows, options.hidden, options.epochs), options.label),
  );
} else {
  throw new Error("usage: ai-value gen|train (see the header of tools/ai-value.ts)");
}
