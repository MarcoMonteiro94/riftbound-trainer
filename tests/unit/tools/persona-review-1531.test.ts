/**
 * Revisor das jogadas da persona (#1531): erro plantado em primeiro, partida da
 * própria busca longa sem perda significativa, saída determinística e sem nomes.
 * Orçamentos pequenos para o CI; os de produção são medidos à parte.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { botInput, botRng, heuristicBot } from "@/lib/sim/ai";
import { TOURNAMENT_DECKS, tournamentDeckConfig, tournamentDeckDefinitions } from "@/lib/sim/cards";
import {
  applyIntent,
  createGame,
  DEFAULT_RULES,
  legalIntents,
  projectState,
  SEATS,
  seedRng,
  type GameConfigInput,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { createMatchReplay, deckListsFromConfig, type MatchReplay } from "@/lib/sim/replay";
import {
  buildReport,
  formatReport,
  loadReview,
  pairedInterval,
  resampleHidden,
  reviewDecision,
  searchPlay,
  winningAttack,
  type ReviewGame,
  type ReviewOptions,
} from "../../../tools/persona-review";

const OPTIONS: ReviewOptions = { seat: "p1", games: 12, seed: 1, budget: 20, longBudget: 60 };
/** A primeira seed em que o p1 chega a um ataque vencedor: achá-la de novo estoura o CI. */
const PLANTED_SEED = 15324;

const config: GameConfigInput = {
  seed: 15310,
  mode: "duel",
  players: {
    p1: tournamentDeckConfig(TOURNAMENT_DECKS[0]!),
    p2: tournamentDeckConfig(TOURNAMENT_DECKS[3]!),
  },
  setup: "interactive",
};
const defs = {
  ...tournamentDeckDefinitions(TOURNAMENT_DECKS[0]!),
  ...tournamentDeckDefinitions(TOURNAMENT_DECKS[3]!),
};

function replayOf(seeded: GameConfigInput, intents: readonly IntentInput[]): Promise<MatchReplay> {
  return createMatchReplay({
    config: seeded,
    defs,
    players: { p1: "Secret Nick", p2: "Other Nick" },
    deckLists: deckListsFromConfig(seeded, defs),
    intents,
    engineVersion: "test",
  });
}

interface Recorded {
  readonly intents: IntentInput[];
  readonly state: GameState;
}

/** Joga até o fim ou até `stop`; o p1 escolhe por `p1`, o p2 pela heurística. */
function record(
  seeded: GameConfigInput,
  p1: (state: GameState, legal: IntentInput[]) => IntentInput,
  stop: (state: GameState, legal: IntentInput[]) => boolean = () => false,
): Recorded {
  let state = createGame(seeded, defs, DEFAULT_RULES);
  const intents: IntentInput[] = [];
  while (state.status.kind !== "finished" && intents.length < 1_000) {
    const legal = { p1: legalIntents(state, "p1", defs), p2: legalIntents(state, "p2", defs) };
    const seat: Seat = SEATS.find((s) => legal[s].some((i) => i.type !== "concede"))!;
    if (seat === "p1" && stop(state, legal.p1)) break;
    const intent =
      seat === "p1"
        ? p1(state, legal.p1)
        : heuristicBot.choose(
            botInput(state, seat, defs, { rng: botRng(7, seat, state.seq), legal: legal[seat] }),
          );
    state = applyIntent(state, intent, defs, DEFAULT_RULES).state;
    intents.push(intent);
  }
  return { intents, state };
}

const heuristicP1 = (state: GameState, legal: IntentInput[]) =>
  heuristicBot.choose(botInput(state, "p1", defs, { rng: botRng(3, "p1", state.seq), legal }));

/** Só as últimas decisões: a revisão inteira não cabe no tempo do CI. */
function reviewLast(game: ReviewGame, count: number) {
  const first = Math.max(0, game.decisions.length - count);
  return buildReport(
    game,
    game.decisions.slice(first).map((_, at) => reviewDecision(game, first + at)),
  );
}

describe("persona review (#1531)", () => {
  let planted: MatchReplay;

  beforeAll(async () => {
    // Primeira partida em que o p1 chega a ter um ataque vencedor; ali ele
    // encerra o turno em vez de atacar.
    for (let seed = PLANTED_SEED; seed < PLANTED_SEED + 20; seed += 1) {
      const seeded = { ...config, seed };
      let found: IntentInput[] | null = null;
      const run = record(seeded, heuristicP1, (state, legal) => {
        if (!legal.some((intent) => intent.type === "endTurn")) return false;
        if (winningAttack(state, legal, "p1", defs) === null) return false;
        found = [legal.find((intent) => intent.type === "endTurn")!];
        return true;
      });
      if (found !== null) {
        planted = await replayOf(seeded, [...run.intents, ...found]);
        return;
      }
    }
    throw new Error("no winning attack found");
  }, 120_000);

  it("puts the planted mistake first, without player names", () => {
    const game = loadReview(planted, OPTIONS);
    const report = reviewLast(game, 6);
    const first = report.items[0]!;
    expect(first.seq).toBe(game.decisions.at(-1)!.state.seq);
    expect(first.played).toBe("End Turn");
    expect(first.better).toMatch(/^Move /);
    expect(first.reasons).toContain("Missed a winning attack");
    expect(first.ci95![0]).toBeGreaterThan(0);
    expect(JSON.stringify(report) + formatReport(report)).not.toMatch(/Nick/);
  }, 180_000);

  it("gives the same output for the same seed", () => {
    const again = () => reviewLast(loadReview(planted, OPTIONS), 3);
    expect(again()).toEqual(again());
  }, 180_000);

  it("finds no significant loss in a match the long search played", async () => {
    const seeded = { ...config, seed: 15311 };
    const game = loadReview(await replayOf(seeded, []), OPTIONS);
    const run = record(
      seeded,
      (state, legal) => {
        const moves = legal.filter((intent) => intent.type !== "concede");
        return moves.length > 1 ? searchPlay(game, state, legal, OPTIONS.longBudget) : moves[0]!;
      },
      // Os primeiros turnos bastam.
      (state) => state.turn.number > 6,
    );
    const review = loadReview(await replayOf(seeded, run.intents), OPTIONS);
    const report = reviewLast(review, review.decisions.length);
    expect(report.decisions).toBeGreaterThan(10);
    expect(report.differing).toBe(0);
    expect(report.items.filter((item) => item.ci95 !== null)).toEqual([]);
  }, 180_000);

  it("counts a turn ended with payable options and a held Reaction, without search", async () => {
    // Sempre passa o Focus e a Priority: perde campos com Reaction na mão.
    const silent = (state: GameState, legal: IntentInput[]) =>
      legal.find((intent) => intent.type === "passFocus" || intent.type === "passPriority") ??
      heuristicP1(state, legal);
    let held = false;
    for (let seed = 15310; seed < 15340 && !held; seed += 1) {
      const seeded = { ...config, seed };
      const replay = await replayOf(seeded, record(seeded, silent).intents);
      held = loadReview(replay, OPTIONS).decisions.some((decision) =>
        decision.later.some((reason) => reason.startsWith("Held a Reaction and then lost ")),
      );
    }
    expect(held).toBe(true);

    // Encerra o turno assim que pode.
    const lazy = (state: GameState, legal: IntentInput[]) =>
      legal.find((intent) => intent.type === "endTurn") ?? heuristicP1(state, legal);
    const run = record(config, lazy, (state) => state.turn.number > 8);
    const game = loadReview(await replayOf(config, run.intents), { ...OPTIONS, games: 2 });
    const at = game.decisions.findIndex(
      (d) => d.made.type === "endTurn" && d.legal.some((i) => i.type === "playCard"),
    );
    const { item } = reviewDecision(game, at);
    expect(item?.reasons.join()).toContain("Ended the turn with payable options: ");
  }, 180_000);

  it("reshuffles only what the seat cannot see", () => {
    const { state } = record(config, heuristicP1, (s) => s.turn.number > 4);
    const world = resampleHidden(state, "p1", defs, seedRng(5));
    expect(projectState(world, "p1")).toEqual(projectState(state, "p1"));
    const hidden = (s: GameState) => s.players.p2.hand.map((id) => s.cards[id]!.defId);
    const worlds = [1, 2, 3, 4].map((n) => resampleHidden(state, "p1", defs, seedRng(n)));
    expect(worlds.some((w) => hidden(w).join() !== hidden(state).join())).toBe(true);
  });

  it("keeps a few one-sided playouts inside the interval", () => {
    const few = pairedInterval([1, 1, 1, 1, ...Array<number>(36).fill(0)]);
    expect(few.diff).toBeCloseTo(0.1);
    expect(few.ci95[0]).toBeLessThan(0);
    expect(pairedInterval(Array<number>(40).fill(1)).ci95[0]).toBeGreaterThan(0.8);
    expect(pairedInterval(Array<number>(40).fill(0)).ci95[0]).toBeLessThan(0);
  });
});
