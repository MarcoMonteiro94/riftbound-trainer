/**
 * #1499: o teto de tempo do planejador contra pessoas cobre um turno cheio numa CPU mais
 * lenta que a de desenvolvimento, e o corte aparece no log.
 */
import { describe, expect, it, vi } from "vitest";
import * as ai from "@/lib/sim/ai";
import { heuristicBot, playMatch, type BotInput } from "@/lib/sim/ai";
import { TOURNAMENT_DECKS, tournamentDeckConfig, tournamentDeckDefinitions } from "@/lib/sim/cards";
import type { IntentInput } from "@/lib/sim/engine";
import { MemoryOnlineStore } from "@/lib/sim/online";
import {
  catalogProfile,
  createPlannerBrain,
  heuristicPersonaPlayer,
  PERSONA_PEOPLE_BUDGET,
  personasByDeck,
  serverPlannerPlayer,
  type PersonaBrain,
  type PersonaPlayer,
  type PersonaSeatContext,
} from "@/server/online/personas";
import { SearchQueue, type SearchRunOptions } from "@/server/online/search-queue";
import { harness, NOON, PERSONA } from "./personas-server-support";
import { TEST_NICKS } from "./persona-test-nicks";

vi.mock("@/lib/sim/ai", async (importOriginal) => {
  const actual = await importOriginal<typeof ai>();
  return { ...actual, createTurnPlanner: vi.fn(actual.createTurnPlanner) };
});

const planners = vi.mocked(ai.createTurnPlanner);

/**
 * Uma decisão de 1 s na máquina de desenvolvimento, numa CPU 2,6 vezes mais lenta (a razão
 * medida entre o PC e o servidor). O relógio falso reparte o tempo pelas jogadas simuladas.
 */
const SLOW_SEARCH_MS = 2_600;

const fiora = personasByDeck("fiora-grand-duelist")[0]!;

/** O começo do último turno da Fiora contra a Diana, um turno cheio de opções (#1540 o
 * deixou no turno 12: os gatilhos de "quando você joga" resolvem depois da magia, 420.4.a). */
function crowdedTurn(): BotInput {
  const deck = (id: string) => TOURNAMENT_DECKS.find((entry) => entry.id === id)!;
  const own = deck("fiora-grand-duelist");
  const other = TOURNAMENT_DECKS.find((entry) => entry.id.startsWith("diana"))!;
  let found: BotInput | null = null;
  playMatch(
    {
      seed: 1501,
      mode: "duel",
      players: { p1: tournamentDeckConfig(other), p2: tournamentDeckConfig(own) },
    },
    { ...tournamentDeckDefinitions(own), ...tournamentDeckDefinitions(other) },
    {
      p1: heuristicBot,
      p2: {
        name: "records the turn",
        choose: (input) => {
          const { turn, pendingDecision } = input.view;
          const ownMain = turn.turnPlayer === "p2" && turn.phase === "main";
          if (found === null && turn.number === 12 && ownMain && pendingDecision === null) {
            found = input;
          }
          return heuristicBot.choose(input);
        },
      },
    },
    { maxSteps: 2_000, botSeed: 1501 },
  );
  return found!;
}

/** Decide com um relógio falso que anda `stepMs` por jogada simulada. */
function decide(brain: PersonaBrain, input: BotInput, clock: { ms: number }, stepMs: number) {
  const search = brain.search(input);
  let next = search.next();
  let steps = 0;
  while (!next.done) {
    steps += 1;
    clock.ms += stepMs;
    next = search.next();
  }
  return { intent: next.value as IntentInput, steps };
}

describe("#1499 teto de tempo contra pessoas", () => {
  it("lets a crowded turn finish on a CPU 2.6 times slower", () => {
    const input = crowdedTurn();
    const context: PersonaSeatContext = {
      matchId: "m1",
      profile: catalogProfile(fiora),
      againstPerson: true,
    };
    const unlimited = decide(
      createPlannerBrain(fiora, { ...context, budget: PERSONA_PEOPLE_BUDGET }),
      input,
      { ms: 0 },
      0,
    );
    // Sem um turno cheio o teste não prova nada.
    expect(unlimited.steps).toBeGreaterThan(1_000);

    const clock = { ms: 0 };
    const cuts: unknown[] = [];
    const brain = serverPlannerPlayer({ tables: heuristicPersonaPlayer }).open!(fiora, {
      ...context,
      now: () => clock.ms,
      onTimeLimit: (cut) => cuts.push(cut),
    });
    const capped = decide(brain, input, clock, SLOW_SEARCH_MS / unlimited.steps);
    // Com o teto de 2 s a jogada era outra: a unidade ia para a Base.
    expect(capped.intent).toEqual(unlimited.intent);
    expect(cuts).toEqual([]);
  }, 60_000);

  it("reports the decision the cap cut", () => {
    const input = crowdedTurn();
    const clock = { ms: 0 };
    const cuts: { seq: number; ms: number; simulatedPlays: number }[] = [];
    const brain = serverPlannerPlayer({ tables: heuristicPersonaPlayer }).open!(fiora, {
      matchId: "m1",
      profile: catalogProfile(fiora),
      againstPerson: true,
      now: () => clock.ms,
      onTimeLimit: (cut) => cuts.push(cut),
    });
    decide(brain, input, clock, 40);
    expect(cuts).toHaveLength(1);
    expect(cuts[0]!.seq).toBe(input.view.seq);
    expect(cuts[0]!.ms).toBeGreaterThanOrEqual(4_800);
    expect(cuts[0]!.simulatedPlays).toBeGreaterThan(0);
  }, 60_000);

  it("keeps the cap under the queue deadline on a short action clock", () => {
    planners.mockClear();
    const brain = serverPlannerPlayer({ tables: heuristicPersonaPlayer }).open!(fiora, {
      matchId: "m1",
      profile: catalogProfile(fiora),
      againstPerson: true,
      now: () => 0,
      searchDeadlineMs: 4_500,
    });
    decide(brain, crowdedTurn(), { ms: 0 }, 0);
    expect(planners.mock.calls[0]![0].timeLimitMs).toBe(3_000);
  }, 60_000);
});

describe("#1499 no servidor", () => {
  /** Um cérebro que avisa o corte a cada decisão: o teste é do prazo e do log da sala. */
  const cutting: PersonaPlayer = {
    name: "cutting",
    choose: heuristicPersonaPlayer.choose,
    open: (persona, context) => ({
      *search(input) {
        context.onTimeLimit?.({ seq: input.view.seq, ms: 8_000, simulatedPlays: 42 });
        return heuristicPersonaPlayer.choose(input, persona);
      },
    }),
  };

  it("gives a person's room a 12 s deadline and logs the cut without any name", async () => {
    const deadlines: (number | undefined)[] = [];
    class Recording extends SearchQueue {
      override run<T>(
        start: () => Generator<unknown, T, void>,
        isCancelled?: () => boolean,
        options: SearchRunOptions = {},
      ) {
        deadlines.push(options.deadlineMs);
        return super.run(start, isCancelled, options);
      }
    }
    const store = new MemoryOnlineStore({ personaNicks: TEST_NICKS, now: () => NOON });
    const actions: string[] = [];
    const test = harness(store, () => actions.push("move"), {
      personaPlayer: cutting,
      personaSearch: new Recording(),
    });
    await test.play();
    for (let turn = 0; turn < 40 && actions.length < 1; turn += 1) await test.advance(2_000);

    expect(deadlines.length).toBeGreaterThan(0);
    expect(new Set(deadlines)).toEqual(new Set([12_000]));
    const cut = test.logs.find((entry) => entry.event === "persona_search_time_limit")!;
    expect(cut.fields).toMatchObject({ personaId: PERSONA.id, ms: 8_000, simulatedPlays: 42 });
    expect(Object.keys(cut.fields).sort()).toEqual(
      ["matchId", "ms", "personaId", "roomCode", "seat", "seq", "simulatedPlays"].sort(),
    );
  });
});
