/** Medição dos planos de sideboard (#1514): pareamento, escolha e confirmação. */

import { describe, expect, it } from "vitest";
import {
  applySideboard,
  cardIdOf,
  findTournamentDeck,
  tournamentDeckConfig,
} from "@/lib/sim/cards";
import {
  bestPerMatchup,
  chosenPlans,
  CONFIRM_PAIRS,
  NO_PLAN,
  PLAN_CANDIDATES,
  plannerJobs,
  screenJobs,
  sideboardedConfig,
  sideboardReport,
  slotOf,
  HALF_SCREEN_PAIRS,
  SCREEN_PAIRS,
  survivors,
  type SideboardGame,
  type Stage,
} from "../../../tools/sideboard-measure";

const PLAN = PLAN_CANDIDATES.find((entry) => entry.id === "control")!;
const OPPONENT = PLAN.opponents[0]!;

/** `wins` de cada lado nos `pairs` primeiros pares, assento p1 e p2. */
function games(
  stage: Stage,
  planId: string,
  pairs: number,
  won: (pair: number) => boolean,
  from = 0,
): SideboardGame[] {
  return Array.from({ length: pairs }, (_, index) => from + index).flatMap((pair) =>
    (["p1", "p2"] as const).map((seat) => ({
      deckId: PLAN.deckId,
      planId,
      opponentDeckId: OPPONENT,
      stage,
      player: "heuristic" as const,
      pair,
      seat,
      won: won(pair),
    })),
  );
}

const state = (...lists: SideboardGame[][]) =>
  new Map(lists.flat().map((game) => [slotOf(game), game]));

describe("planos candidatos", () => {
  it("são trocas legais dos decks fortes, contra decks de torneio", () => {
    for (const plan of PLAN_CANDIDATES) {
      const deck = findTournamentDeck(plan.deckId)!;
      expect(applySideboard(deck, plan.swaps)).toMatchObject({ ok: true });
      expect(plan.opponents.length).toBeGreaterThan(0);
      for (const id of plan.opponents) expect(findTournamentDeck(id)).toBeDefined();
    }
  });

  it("troca no lugar: só as posições trocadas mudam na lista", () => {
    const deck = findTournamentDeck(PLAN.deckId)!;
    const before = tournamentDeckConfig(deck).mainDeck;
    const after = sideboardedConfig(deck, PLAN.swaps).mainDeck;
    const changed = after.flatMap((card, index) => (card === before[index] ? [] : [card]));
    expect(changed.sort()).toEqual(PLAN.swaps.map((swap) => cardIdOf(swap.in)).sort());
  });

  it("jogam com e sem a troca os mesmos pares, e o jogo sem troca entra uma vez", () => {
    const jobs = screenJobs();
    expect(new Set(jobs.map(slotOf)).size).toBe(jobs.length);
    const of = (planId: string) =>
      jobs
        .filter(
          (job) =>
            job.deckId === PLAN.deckId && job.opponentDeckId === OPPONENT && job.planId === planId,
        )
        .map((job) => `${job.pair}${job.seat}`)
        .sort();
    expect(of(PLAN.id)).toEqual(of(NO_PLAN));
    expect(of(PLAN.id)).toHaveLength(HALF_SCREEN_PAIRS * 2);
  });
});

describe("escolha e confirmação", () => {
  const base = games("pick", NO_PLAN, 96, (pair) => pair % 2 === 0);

  it("escolhe pela triagem e exige 2 pontos em todos os pares da escolha", () => {
    // Ganha na triagem e perde o ganho nos pares seguintes.
    const lucky = games("pick", PLAN.id, SCREEN_PAIRS, (pair) => pair % 2 === 0 || pair < 4);
    const fading = games(
      "pick",
      PLAN.id,
      64,
      (pair) => pair % 2 === 0 && pair > SCREEN_PAIRS + 8,
      SCREEN_PAIRS,
    );
    expect(bestPerMatchup(state(base, lucky))).toEqual([
      expect.objectContaining({ planId: PLAN.id, opponentDeckId: OPPONENT }),
    ]);
    expect(chosenPlans(state(base, lucky))).toHaveLength(1);
    expect(chosenPlans(state(base, lucky, fading))).toEqual([]);
  });

  it("corta na metade quem está claramente abaixo de não trocar", () => {
    const worse = games("pick", PLAN.id, HALF_SCREEN_PAIRS, (pair) => pair % 4 === 0);
    const even = games("pick", PLAN.id, HALF_SCREEN_PAIRS, (pair) => pair % 2 === 0);
    const kept = (list: SideboardGame[]) =>
      survivors(state(base, list)).some(
        (matchup) =>
          matchup.planId === PLAN.id &&
          matchup.deckId === PLAN.deckId &&
          matchup.opponentDeckId === OPPONENT,
      );
    expect(kept(even)).toBe(true);
    expect(kept(worse)).toBe(false);
    expect(bestPerMatchup(state(base, worse))).toEqual([]);
  });

  it("leva ao planejador só o que ganhou na confirmação, em pares novos", () => {
    const picked = games("pick", PLAN.id, SCREEN_PAIRS, () => true);
    const confirmBase = games("confirm", NO_PLAN, 10, (pair) => pair < 5);
    const lost = games("confirm", PLAN.id, 10, (pair) => pair < 4);
    const won = games("confirm", PLAN.id, 10, (pair) => pair < 7);
    expect(plannerJobs(state(base, picked, confirmBase, lost), 2)).toEqual([]);
    const jobs = plannerJobs(state(base, picked, confirmBase, won), 2);
    expect(jobs).toHaveLength(2 * 2 * 2);
    expect(jobs.every((job) => job.player === "planner" && job.pair >= CONFIRM_PAIRS)).toBe(true);
  });

  it("mede o ganho do conjunto só nos jogos de confirmação", () => {
    const picked = games("pick", PLAN.id, SCREEN_PAIRS, () => true);
    const confirmBase = games("confirm", NO_PLAN, 10, (pair) => pair < 5);
    const confirmPlan = games("confirm", PLAN.id, 10, (pair) => pair < 4);
    const report = sideboardReport(state(base, picked, confirmBase, confirmPlan));
    expect(report.confirmed).toEqual([expect.objectContaining({ games: 20, changed: 2 })]);
    expect(report.setGain).toBeCloseTo(-0.1);
    expect(report.seriesGain).toBeCloseTo(-0.1 / 32);
  });
});
