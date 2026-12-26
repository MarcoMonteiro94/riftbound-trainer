/**
 * #1501: o planejador só contra pessoas (mais orçamento e teto por decisão), com limite de
 * buscas ao mesmo tempo e queda para a heurística quando o processo fica sem CPU.
 */
import { describe, expect, it, vi } from "vitest";
import * as ai from "@/lib/sim/ai";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";
import { createGame, legalIntents } from "@/lib/sim/engine";
import { MemoryOnlineStore } from "@/lib/sim/online";
import { loadOnlineConfig, serverPersonaPlayer } from "@/server/online/config";
import {
  catalogProfile,
  heuristicPersonaPlayer,
  openPersonaBrain,
  type PersonaSeatContext,
} from "@/server/online/personas";
import { SearchQueue, type SearchDrop } from "@/server/online/search-queue";
import { harness, NOON, PERSONA } from "./personas-server-support";
import { TEST_NICKS } from "./persona-test-nicks";

vi.mock("@/lib/sim/ai", async (importOriginal) => {
  const actual = await importOriginal<typeof ai>();
  return { ...actual, createTurnPlanner: vi.fn(actual.createTurnPlanner) };
});

const planners = vi.mocked(ai.createTurnPlanner);
const { botInput, botRng } = ai;

const context = (againstPerson: boolean): PersonaSeatContext => ({
  matchId: "m1",
  profile: catalogProfile(PERSONA),
  againstPerson,
});

const playerFor = (env: Record<string, string>) => serverPersonaPlayer(loadOnlineConfig(env));
const heavy = (env: Record<string, string>, againstPerson: boolean): boolean =>
  openPersonaBrain(playerFor(env), PERSONA, context(againstPerson)).heavy === true;

describe("#1501 ONLINE_PERSONA_PLANNER separa os casos", () => {
  it("reads the three modes and the two knobs", () => {
    expect(loadOnlineConfig({}).personaPlanner).toBe("off");
    expect(loadOnlineConfig({ ONLINE_PERSONA_PLANNER: "0" }).personaPlanner).toBe("off");
    expect(loadOnlineConfig({ ONLINE_PERSONA_PLANNER: "people" }).personaPlanner).toBe("people");
    expect(loadOnlineConfig({ ONLINE_PERSONA_PLANNER: "1" }).personaPlanner).toBe("all");
    const defaults = loadOnlineConfig({});
    expect([defaults.personaPlannerBudget, defaults.personaMaxSearches]).toEqual([480, 2]);
    const set = loadOnlineConfig({
      ONLINE_PERSONA_PLANNER_BUDGET: "960",
      ONLINE_PERSONA_MAX_SEARCHES: "1",
    });
    expect([set.personaPlannerBudget, set.personaMaxSearches]).toEqual([960, 1]);
  });

  it("people: the planner only against a person", () => {
    const env = { ONLINE_PERSONA_PLANNER: "people" };
    expect(heavy(env, true)).toBe(true);
    expect(heavy(env, false)).toBe(false);
  });

  it("all: the planner on both, with the larger budget only against a person", () => {
    const env = { ONLINE_PERSONA_PLANNER: "1" };
    expect(heavy(env, true)).toBe(true);
    expect(heavy(env, false)).toBe(true);
  });

  it("off: the heuristic player itself", () => {
    expect(playerFor({})).toBe(heuristicPersonaPlayer);
  });

  it("#1499: the measured strength only against a person", () => {
    const state = createGame(duelConfigF2(1), DECK_DEFS);
    const input = botInput(state, "p1", DECK_DEFS, {
      rng: botRng(1, "p1", state.seq),
      legal: legalIntents(state, "p1", DECK_DEFS),
    });
    const optionsFor = (againstPerson: boolean) => {
      planners.mockClear();
      const brain = openPersonaBrain(
        playerFor({ ONLINE_PERSONA_PLANNER: "1" }),
        PERSONA,
        // Sem erro do perfil, que pularia a busca.
        { ...context(againstPerson), profile: { ...catalogProfile(PERSONA), errorRate: 0 } },
      );
      // O planejador nasce na primeira busca.
      brain.search(input).next();
      return planners.mock.calls[0]![0];
    };
    expect(optionsFor(true)).toMatchObject(ai.PLANNER_STRENGTH);
    expect(optionsFor(false).value).toBeUndefined();
    expect(optionsFor(false).attackCandidates).toBeUndefined();
  });
});

/** Fila de relógio falso: cada passo gasta `stepMs` de parede e `cpuStepMs` de CPU. */
function fakeQueue(options: { maxHeavy?: number; stepMs?: number; cpuStepMs?: number } = {}) {
  let time = 0;
  let cpu = 0;
  const { maxHeavy, stepMs = 8, cpuStepMs = stepMs } = options;
  const queue = new SearchQueue({
    sliceMs: 8,
    now: () => time,
    cpuMs: () => cpu,
    ...(maxHeavy === undefined ? {} : { maxHeavy }),
    yieldToLoop: async () => {},
  });
  function* work(steps: number): Generator<void, string, void> {
    for (let step = 0; step < steps; step += 1) {
      time += stepMs;
      cpu += cpuStepMs;
      yield;
    }
    return "done";
  }
  const run = (
    steps: number,
    runOptions: { heavy?: boolean; urgent?: boolean; deadlineMs?: number } = {},
    isCancelled?: () => boolean,
  ) => {
    const drops: SearchDrop[] = [];
    const result = queue.run(() => work(steps), isCancelled, {
      ...runOptions,
      onDrop: (reason) => drops.push(reason),
    });
    return result.then((outcome) => ({ outcome, drops }));
  };
  return { run };
}

describe("#1501 limite de buscas e processo sem CPU", () => {
  it("refuses a heavy search above the limit and lets the light ones in", async () => {
    const { run } = fakeQueue({ maxHeavy: 1 });
    const [first, second, light] = await Promise.all([
      run(3, { heavy: true }),
      run(3, { heavy: true }),
      run(3),
    ]);
    expect(first.outcome?.value).toBe("done");
    expect(second).toEqual({ outcome: null, drops: ["busy"] });
    expect(light.outcome?.value).toBe("done");
    expect((await run(3, { heavy: true })).outcome?.value).toBe("done");
  });

  it("does not count table searches against a person's room", async () => {
    const { run } = fakeQueue({ maxHeavy: 1 });
    const [table, person, other] = await Promise.all([
      run(3, { heavy: true }),
      run(3, { heavy: true, urgent: true }),
      run(3, { heavy: true, urgent: true }),
    ]);
    expect(table.outcome?.value).toBe("done");
    expect(person.outcome?.value).toBe("done");
    expect(other.drops).toEqual(["busy"]);
  });

  it("drops a heavy search when the process waits for CPU", async () => {
    const throttled = fakeQueue({ stepMs: 80, cpuStepMs: 5 });
    expect(await throttled.run(5, { heavy: true })).toEqual({ outcome: null, drops: ["stalled"] });
    // A leve segue até o fim: parar não devolve nada a ninguém.
    expect((await throttled.run(5)).outcome?.value).toBe("done");
    // Uma que acaba dentro da própria fatia vale.
    expect((await throttled.run(0, { heavy: true })).outcome?.value).toBe("done");
  });

  it("keeps a heavy search that is only busy computing", async () => {
    const { run } = fakeQueue({ stepMs: 80 });
    expect((await run(5, { heavy: true })).outcome?.value).toBe("done");
  });

  it("drops a heavy search when the event loop is behind with other work", async () => {
    let time = 0;
    const queue = new SearchQueue({
      sliceMs: 8,
      now: () => time,
      cpuMs: () => time,
      yieldToLoop: async () => {
        time += 150;
      },
    });
    function* work(): Generator<void, string, void> {
      for (let step = 0; step < 5; step += 1) {
        time += 8;
        yield;
      }
      return "done";
    }
    const drops: SearchDrop[] = [];
    const heavyRun = await queue.run(work, undefined, {
      heavy: true,
      onDrop: (reason) => drops.push(reason),
    });
    expect([heavyRun, drops]).toEqual([null, ["stalled"]]);
    expect((await queue.run(work))?.value).toBe("done");
  });

  it("tells a missed deadline from a cancellation", async () => {
    const { run } = fakeQueue();
    expect((await run(9, { deadlineMs: 16 })).drops).toEqual(["deadline"]);
    expect((await run(9, {}, () => true)).drops).toEqual(["cancelled"]);
  });
});

describe("#1501 no servidor, com o planejador contra pessoas", () => {
  const play = async (queue: SearchQueue) => {
    planners.mockClear();
    const store = new MemoryOnlineStore({ personaNicks: TEST_NICKS, now: () => NOON });
    const actions: string[] = [];
    const test = harness(store, () => actions.push("move"), {
      personaPlayer: playerFor({ ONLINE_PERSONA_PLANNER: "people" }),
      personaSearch: queue,
    });
    await test.play();
    for (let turn = 0; turn < 40 && actions.length < 3; turn += 1) await test.advance(2_000);
    return { ...test, actions };
  };

  it("gives the planner the larger budget and the time cap", async () => {
    const { actions } = await play(new SearchQueue());
    expect(actions.length).toBeGreaterThan(0);
    expect(planners.mock.calls[0]![0]).toMatchObject({ budget: 480, timeLimitMs: 8_000 });
    expect(planners.mock.calls[0]![0].now).toBeTypeOf("function");
  });

  it("plays the heuristic, without error, when no search fits", async () => {
    const { actions, logs } = await play(new SearchQueue({ maxHeavy: 0 }));
    expect(actions.length).toBeGreaterThan(0);
    expect(planners).not.toHaveBeenCalled();
    const events = logs.map((entry) => entry.event);
    expect(events).toContain("persona_search_dropped");
    expect(events).not.toContain("persona_search_deadline");
    expect(events).not.toContain("persona_intent_rejected");
    expect(logs.find((entry) => entry.event === "persona_search_dropped")?.fields.reason).toBe(
      "busy",
    );
  });
});
