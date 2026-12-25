/**
 * Força medida contra pessoas (#1501): gera a tabela `DECK_STRENGTH` de
 * `src/server/online/personas/strength.ts` e compara o jogador que enfrenta pessoas com a
 * persona de hoje.
 *
 * Uso:
 *   pnpm personas:deck-strength -- --out=decks.jsonl                 # tabela por deck
 *   pnpm personas:deck-strength -- --vs=today --out=today.jsonl      # sem erro x com erro
 *   pnpm personas:deck-strength -- --vs=style --out=style.jsonl      # padrão x estilo sem ruído
 *   pnpm personas:deck-strength -- --report=a.jsonl,b.jsonl          # junta e resume
 *
 * `--games` é o número de seeds (por par de decks ou por persona), cada uma jogada nos dois
 * assentos. `--shard=i/n` divide o trabalho entre processos (`nice -n 10`, no máximo 4 no PC
 * compartilhado). Sem rede e sem banco.
 */

import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { heuristicBot, type BotInput } from "@/lib/sim/ai";
import { TOURNAMENT_DECKS } from "@/lib/sim/cards";
import {
  createPersonaChooser,
  PERSONAS,
  stableHash32,
  strongPersonaPlayer,
  type Persona,
  type PersonaPlayer,
} from "@/server/online/personas";
import { playPersonaFastMatch } from "@/server/online/personas/fast";
import { wilsonInterval } from "@/server/online/personas/learning";

type Versus = "decks" | "today" | "style";

interface Job {
  /** Chave do resultado: o deck de `a` (tabela) ou a persona comparada. */
  readonly a: string;
  readonly b: string;
  readonly deckA: string;
  readonly deckB: string;
  readonly seed: number;
  /** Assento de `a`; a mesma seed é jogada com os dois. */
  readonly seatOfA: "p1" | "p2";
}

export interface StrengthRow extends Job {
  readonly versus: Versus;
  /** `null`: a partida não terminou. */
  readonly aWon: boolean | null;
}

export function strengthJobs(versus: Versus, games: number, baseSeed: number): readonly Job[] {
  const matchups =
    versus === "decks"
      ? TOURNAMENT_DECKS.flatMap((first, index) =>
          TOURNAMENT_DECKS.slice(index + 1).map((second) => ({
            a: first.id,
            b: second.id,
            deckA: first.id,
            deckB: second.id,
          })),
        )
      : PERSONAS.map((persona) => ({
          a: persona.id,
          b: persona.id,
          deckA: persona.tournamentDeckId,
          deckB: persona.tournamentDeckId,
        }));
  return Array.from({ length: games }, (_, game) => game).flatMap((game) =>
    matchups.flatMap((matchup) =>
      (["p1", "p2"] as const).map((seatOfA) => ({
        ...matchup,
        seed: stableHash32(`strength:${baseSeed}:${matchup.a}:${matchup.b}:${game}`),
        seatOfA,
      })),
    ),
  );
}

/** Um assento por persona de enchimento: só o id muda a seed do bot, o deck vem do job. */
function seatPersona(id: string): Persona {
  return { ...PERSONAS[0]!, id };
}

/**
 * Na tabela por deck, os dois assentos jogam como contra uma pessoa. Nas comparações, `a` joga
 * assim e `b` como a persona joga hoje (`today`) ou com o estilo dela sem ruído (`style`).
 */
function playerFor(versus: Versus, job: Job): PersonaPlayer {
  if (versus === "decks") return strongPersonaPlayer;
  const rival = PERSONAS.find((persona) => persona.id === job.b)!;
  const rivalBot = createPersonaChooser(versus === "style" ? { ...rival, skill: 100 } : rival);
  return {
    name: versus,
    choose: (input: BotInput, persona: Persona) =>
      persona.id === "strong" ? heuristicBot.choose(input) : rivalBot.choose(input),
  };
}

export function playStrengthJob(versus: Versus, job: Job): StrengthRow {
  const a = seatPersona(versus === "decks" ? PERSONAS[0]!.id : "strong");
  const b = seatPersona(versus === "decks" ? PERSONAS[1]!.id : job.b);
  const aIsP1 = job.seatOfA === "p1";
  const outcome = playPersonaFastMatch({
    p1: aIsP1 ? a : b,
    p2: aIsP1 ? b : a,
    deckIds: aIsP1 ? { p1: job.deckA, p2: job.deckB } : { p1: job.deckB, p2: job.deckA },
    matchId: `strength-${versus}-${job.a}-${job.b}-${job.seed}-${job.seatOfA}`,
    seed: job.seed,
    player: playerFor(versus, job),
  });
  return {
    ...job,
    versus,
    aWon: outcome.winner === null ? null : outcome.winner === job.seatOfA,
  };
}

export interface StrengthScore {
  readonly id: string;
  readonly wins: number;
  readonly games: number;
}

/** Vitórias por deck (tabela) ou do jogador contra pessoas sobre cada persona. */
export function scoreRows(rows: readonly StrengthRow[]): readonly StrengthScore[] {
  const scores = new Map<string, { wins: number; games: number }>();
  const add = (id: string, won: boolean): void => {
    const score = scores.get(id) ?? { wins: 0, games: 0 };
    scores.set(id, { wins: score.wins + (won ? 1 : 0), games: score.games + 1 });
  };
  for (const row of rows) {
    if (row.aWon === null) continue;
    add(row.a, row.aWon);
    if (row.versus === "decks") add(row.b, !row.aWon);
  }
  return [...scores]
    .map(([id, score]) => ({ id, ...score }))
    .sort((a, b) => b.wins / b.games - a.wins / a.games || a.id.localeCompare(b.id));
}

function percent(value: number): string {
  return (value * 100).toFixed(1);
}

function line(id: string, wins: number, games: number): string {
  const { low, high } = wilsonInterval(wins, games);
  return `${id}: ${percent(wins / games)}% (${wins}/${games}, CI95 ${percent(low)}–${percent(high)})`;
}

export function strengthReport(rows: readonly StrengthRow[]): string {
  if (rows.length === 0) return "No games.";
  const versus = rows[0]!.versus;
  const scores = scoreRows(rows);
  const unfinished = rows.filter((row) => row.aWon === null).length;
  const lines = [
    `${versus}: ${rows.length} games, ${unfinished} unfinished`,
    ...scores.map((score) => line(score.id, score.wins, score.games)),
  ];
  if (versus === "decks") {
    lines.push(
      "",
      "DECK_STRENGTH:",
      ...scores.map((score) => `  "${score.id}": ${percent(score.wins / score.games)},`),
    );
  } else {
    const wins = scores.reduce((sum, score) => sum + score.wins, 0);
    const games = scores.reduce((sum, score) => sum + score.games, 0);
    lines.push("", line("total", wins, games));
  }
  return lines.join("\n");
}

function main(argv: readonly string[]): void {
  const { values } = parseArgs({
    args: argv[0] === "--" ? [...argv.slice(1)] : [...argv],
    options: {
      vs: { type: "string", default: "decks" },
      games: { type: "string", default: "20" },
      seed: { type: "string", default: "1501" },
      shard: { type: "string", default: "0/1" },
      out: { type: "string" },
      report: { type: "string" },
    },
  });
  if (values.report !== undefined) {
    const rows = values.report
      .split(",")
      .flatMap((file) => readFileSync(file, "utf8").trim().split("\n"))
      .map((text) => JSON.parse(text) as StrengthRow);
    console.log(strengthReport(rows));
    return;
  }
  const versus = values.vs as Versus;
  if (!["decks", "today", "style"].includes(versus)) throw new Error(`Unknown --vs=${versus}`);
  const [index, count] = values.shard.split("/").map(Number) as [number, number];
  const jobs = strengthJobs(versus, Number(values.games), Number(values.seed)).filter(
    (_, position) => position % count === index,
  );
  const rows = jobs.map((job) => {
    const row = playStrengthJob(versus, job);
    if (values.out !== undefined) appendFileSync(values.out, `${JSON.stringify(row)}\n`);
    return row;
  });
  console.log(strengthReport(rows));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
