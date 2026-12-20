/**
 * #654: invariantes em massa, bot × bot, com decks da auditoria 5 (Signature
 * até 3, unit/gear/spell misturados, 1-3 cópias, Legends variadas) e os bots
 * heurístico e aleatório. Por partida: nunca "nenhum intent legal além de
 * concede", o `replay(log)` reproduz o `hashState` final e a conservação de
 * cartas vale no fim (e a cada `CONSERVATION_EVERY` passos).
 *
 * Custo: ~10 ms por passo. O CI roda um subconjunto fixo (1 seed a cada
 * `STRIDE`) mais as regressões; `MASS_INVARIANTS=full` roda as ~110 seeds.
 */
import { describe, expect, it } from "vitest";
import { botInput, botRng, heuristicBot, randomBot, type Bot } from "@/lib/sim/ai";
import {
  applyIntent,
  assertConservation,
  createGame,
  DEFAULT_RULES,
  hashState,
  legalIntents,
  replay,
  SEATS,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { auditMatch } from "./support/audit-deck";

const FULL = process.env.MASS_INVARIANTS === "full";
const MAX_STEPS = 3_000;
const CONSERVATION_EVERY = 100;
const STRIDE = 6;
const TRUSTED = { trusted: true } as const;

type BotKind = "heuristic" | "random" | "mixed";
interface Case {
  readonly seed: number;
  readonly bots: BotKind;
  /** Regressão das issues #650, #651 e #652 (seed da auditoria). */
  readonly regression?: string;
}

/** Seeds das issues de dead end/crash da auditoria 5, no gerador portado. */
const REGRESSIONS: readonly Case[] = [
  { seed: 90002, bots: "heuristic", regression: "#650 Facebreaker" },
  { seed: 94007, bots: "heuristic", regression: "#650 One-Two Punch" },
  { seed: 110030, bots: "random", regression: "#650 Friendship" },
  { seed: 111020, bots: "random", regression: "#650 Vengeance" },
  { seed: 111034, bots: "random", regression: "#650 Dancing Grenade" },
  { seed: 100027, bots: "heuristic", regression: "#651 Kha'Zix - Voidreaver" },
  { seed: 111028, bots: "random", regression: "#652 An Offer You Can't Refuse" },
];
const KINDS: readonly BotKind[] = ["heuristic", "random", "mixed"];
/** 108 seeds consecutivas a partir de 200000 que geram dois decks legais. */
const GENERAL: readonly Case[] = (() => {
  const cases: Case[] = [];
  for (let seed = 200_000; cases.length < 108; seed++) {
    if (auditMatch(seed) !== undefined)
      cases.push({ seed, bots: KINDS[cases.length % KINDS.length]! });
  }
  return cases;
})();
const ALL: readonly Case[] = [...REGRESSIONS, ...GENERAL];
const SELECTED: readonly Case[] = FULL
  ? ALL
  : [...REGRESSIONS, ...GENERAL.filter((_, i) => i % STRIDE === 0)];

function botsFor(kind: BotKind, seed: number): Record<Seat, Bot> {
  if (kind === "heuristic") return { p1: heuristicBot, p2: heuristicBot };
  if (kind === "random") return { p1: randomBot, p2: randomBot };
  return seed % 2 === 0 ? { p1: heuristicBot, p2: randomBot } : { p1: randomBot, p2: heuristicBot };
}

function play(test: Case) {
  const match = auditMatch(test.seed);
  if (match === undefined) throw new Error(`seed ${test.seed}: no legal deck could be generated`);
  const { config, defs } = match;
  const bots = botsFor(test.bots, test.seed);
  const label = `seed ${test.seed} (${test.bots}, ${match.legends.join(" x ")})`;
  let state = createGame(config, defs, DEFAULT_RULES);
  const log: IntentInput[] = [];
  while (state.status.kind !== "finished") {
    if (log.length >= MAX_STEPS) {
      throw new Error(`${label}: match did not finish within ${MAX_STEPS} steps`);
    }
    const legal = {
      p1: legalIntents(state, "p1", defs, DEFAULT_RULES, TRUSTED),
      p2: legalIntents(state, "p2", defs, DEFAULT_RULES, TRUSTED),
    };
    const acting = SEATS.filter((s) => legal[s].some((i) => i.type !== "concede"));
    // Escolha de battlefield (setup interativo): os dois agem, p1 primeiro.
    if (
      acting.length === 2 &&
      (state.turn.phase === "battlefield" || state.turn.phase === "mulligan")
    )
      acting.splice(1);
    if (acting.length !== 1) {
      throw new Error(
        `${label}: dead end at step ${log.length}, no legal intent besides concede; ` +
          `pendingDecision = ${JSON.stringify(state.pendingDecision)}`,
      );
    }
    const seat = acting[0]!;
    const intent = bots[seat].choose(
      botInput(state, seat, defs, {
        rng: botRng(test.seed, seat, state.seq),
        rules: DEFAULT_RULES,
        legal: legal[seat],
      }),
    );
    try {
      state = applyIntent(state, intent, defs, DEFAULT_RULES, TRUSTED).state;
    } catch (error) {
      throw new Error(`${label}: step ${log.length} threw on ${JSON.stringify(intent)}: ${error}`, {
        cause: error,
      });
    }
    log.push(intent);
    if (log.length % CONSERVATION_EVERY === 0) assertConservation(state);
  }
  assertConservation(state);
  const replayed = replay(config, log, defs, DEFAULT_RULES).state;
  expect(hashState(replayed), `${label}: replay hash differs`).toBe(hashState(state));
  return { match, steps: log.length };
}

describe("bot × bot invariants on audit decks (#654)", () => {
  it("covers at least 100 fixed seeds, 20 Legends and Signature cards", () => {
    expect(ALL.length).toBeGreaterThanOrEqual(100);
    expect(new Set(ALL.map((c) => c.seed)).size).toBe(ALL.length);
    const matches = ALL.map((c) => auditMatch(c.seed));
    expect(matches.every((m) => m !== undefined)).toBe(true);
    const legends = new Set(matches.flatMap((m) => m!.legends));
    expect(legends.size).toBeGreaterThanOrEqual(20);
    expect(matches.filter((m) => m!.signatureCount > 0).length).toBeGreaterThan(50);
    expect(new Set(ALL.map((c) => c.bots)).size).toBe(3);
  });

  it.each(SELECTED.map((c) => [`${c.seed} ${c.bots}${c.regression ? ` ${c.regression}` : ""}`, c]))(
    "seed %s: no dead end, replay hash matches, cards conserved",
    (_name, test) => {
      const { steps } = play(test as Case);
      expect(steps).toBeGreaterThan(0);
    },
    120_000,
  );
});
