// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  botInput,
  botRng,
  createBot,
  heuristicBot,
  poolFromConfig,
  type BotInput,
} from "@/lib/sim/ai";
import {
  createBotRunner,
  createMatchController,
  type BotWorkerRequest,
  type BotWorkerResponse,
  type MatchController,
  type WorkerLike,
} from "@/lib/sim/client";
import { createBotWorkerHost } from "@/lib/sim/client/bot-worker-host";
import { BotCancelledError } from "@/lib/sim/client/bot-runner";
import { DECK_A_F2, DECK_DEFS, duelConfig, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";
import { createGame, HIDDEN_DEF_ID, SEATS, type IntentInput, type Seat } from "@/lib/sim/engine";

const OPTIONS = { config: duelConfig(7), defs: DECK_DEFS, viewer: "p1" as Seat };

function actingSeat(controller: MatchController): Seat | null {
  const seats = SEATS.filter((seat) =>
    controller.legalIntents(seat).some((intent) => intent.type !== "concede"),
  );
  return seats.length === 1 ? seats[0]! : null;
}

/** Plays p1's choices (keep the hand, then end the turn) until `stop` holds. */
function playP1UntilEndTurn(controller: MatchController): void {
  for (let i = 0; i < 50; i++) {
    const legal = controller.legalIntents("p1").filter((intent) => intent.type !== "concede");
    if (legal.length === 0) return;
    const intent =
      legal.find((o) => o.type === "mulligan" && o.cardIds.length === 0) ??
      legal.find((o) => o.type === "endTurn") ??
      legal[0]!;
    expect(controller.dispatch(intent).ok).toBe(true);
    if (intent.type === "endTurn") return;
  }
}

/** A runner the test resolves by hand, to model a slow worker. */
function manualRunner() {
  const requests: {
    input: BotInput;
    resolve: (intent: IntentInput) => void;
    reject: (error: Error) => void;
  }[] = [];
  const cancel = vi.fn();
  return {
    requests,
    cancel,
    choose: (input: BotInput) =>
      new Promise<IntentInput>((resolve, reject) => {
        requests.push({ input, resolve, reject });
      }),
  };
}

describe("attachBot with the synchronous fallback (jsdom has no Worker)", () => {
  it("plays p2 after p1 ends the turn, until Priority comes back to p1", async () => {
    const controller = createMatchController(OPTIONS);
    controller.attachBot("p2", createBotRunner("facil", { defs: DECK_DEFS }), { botSeed: 1 });
    // Mulligan phase: p1 keeps its hand and p2 (the bot) answers.
    playP1UntilEndTurn(controller);
    await vi.waitFor(() => {
      expect(controller.isBotThinking()).toBe(false);
      expect(actingSeat(controller)).toBe("p1");
    });
    const bySeat = controller.getLog().map((entry) => entry.intent.seat);
    expect(bySeat).toContain("p2");
    expect(controller.getBotError()).toBeNull();
  });

  it("works with both seats driven by bots", async () => {
    const controller = createMatchController(OPTIONS);
    controller.attachBot("p1", createBotRunner("facil"), { botSeed: 2 });
    controller.attachBot("p2", createBotRunner("normal"), { botSeed: 3 });
    await vi.waitFor(() => expect(controller.getLog().length).toBeGreaterThan(30));
    expect(controller.getBotError()).toBeNull();
  });
});

/** A match after both mulligans and startGame, in p1's Main Phase (seed 7: p1 starts). */
const AT_P1_MAIN: readonly IntentInput[] = [
  { type: "mulligan", seat: "p1", cardIds: [] },
  { type: "mulligan", seat: "p2", cardIds: [] },
  { type: "startGame", seat: "p1" },
];
function atP1Main() {
  return createMatchController({ ...OPTIONS, initialIntents: AT_P1_MAIN });
}
function endP1Turn(controller: MatchController): void {
  expect(controller.dispatch({ type: "endTurn", seat: "p1" })).toEqual({ ok: true });
}

describe("undo while the bot is thinking", () => {
  it("cancels the runner and drops the late answer", async () => {
    const controller = atP1Main();
    const runner = manualRunner();
    controller.attachBot("p2", runner, { botSeed: 1 });
    expect(runner.requests).toHaveLength(0);
    endP1Turn(controller);
    await vi.waitFor(() => expect(runner.requests.length).toBe(1));
    expect(controller.isBotThinking()).toBe(true);
    const request = runner.requests[0]!;
    const log = controller.getLog();

    expect(controller.undo()).toBe(true);
    expect(runner.cancel).toHaveBeenCalled();
    expect(controller.isBotThinking()).toBe(false);

    const stateAfterUndo = controller.getState();
    request.resolve(request.input.legal.find((i) => i.type !== "concede")!);
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getState()).toBe(stateAfterUndo);
    expect(controller.getLog().length).toBeLessThan(log.length);
    expect(controller.getBotError()).toBeNull();
  });

  it("ignores a rejection that arrives after the undo", async () => {
    const controller = atP1Main();
    const runner = manualRunner();
    controller.attachBot("p2", runner, { botSeed: 1 });
    endP1Turn(controller);
    await vi.waitFor(() => expect(runner.requests.length).toBe(1));
    controller.undo();
    runner.requests[0]!.reject(new BotCancelledError());
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getBotError()).toBeNull();
  });
});

describe("bot errors and detach", () => {
  it("surfaces an illegal move as getBotError instead of looping", async () => {
    const controller = atP1Main();
    const runner = manualRunner();
    controller.attachBot("p2", runner, { botSeed: 1 });
    endP1Turn(controller);
    await vi.waitFor(() => expect(runner.requests.length).toBe(1));
    runner.requests[0]!.resolve({ type: "mulligan", seat: "p2", cardIds: [] });
    await vi.waitFor(() => expect(controller.getBotError()).not.toBeNull());
    expect(controller.isBotThinking()).toBe(false);
  });

  it("detach cancels the pending request", async () => {
    const controller = atP1Main();
    const runner = manualRunner();
    const detach = controller.attachBot("p2", runner, { botSeed: 1 });
    endP1Turn(controller);
    await vi.waitFor(() => expect(runner.requests.length).toBe(1));
    detach();
    expect(runner.cancel).toHaveBeenCalled();
    expect(controller.isBotThinking()).toBe(false);
  });
});

describe("the worker protocol", () => {
  /** A fake Worker: structured-clones both ways like postMessage and runs the real host. */
  function fakeWorker() {
    const host = createBotWorkerHost();
    const sent: BotWorkerRequest[] = [];
    const worker: WorkerLike & { terminated: boolean } = {
      terminated: false,
      onmessage: null,
      onerror: null,
      postMessage(message) {
        const cloned = structuredClone(message);
        sent.push(cloned);
        const response = host.handle(cloned);
        if (response) {
          const back: BotWorkerResponse = structuredClone(response);
          setTimeout(() => worker.onmessage?.({ data: back }), 0);
        }
      },
      terminate() {
        worker.terminated = true;
      },
    };
    return { worker, sent };
  }

  it("sends defs once in init and no hidden information of p1 in a request", async () => {
    const SECRET = "secret-card-of-p1";
    const defs = {
      ...DECK_DEFS,
      [SECRET]: { ...DECK_DEFS["a-unit-1"]!, id: SECRET, name: SECRET },
    };
    const base = duelConfigF2(5);
    const config = {
      ...base,
      players: {
        ...base.players,
        p1: { ...DECK_A_F2, mainDeck: DECK_A_F2.mainDeck.map(() => SECRET) },
      },
    };
    const { worker, sent } = fakeWorker();
    const controller = createMatchController({ config, defs, viewer: "p1" });
    expect(
      controller.getState().players.p1.hand.map((id) => controller.getState().cards[id]!.defId),
    ).toContain(SECRET);
    controller.attachBot("p2", createBotRunner("facil", { defs, createWorker: () => worker }), {
      botSeed: 1,
    });
    playP1UntilEndTurn(controller);
    await vi.waitFor(() => {
      expect(controller.isBotThinking()).toBe(false);
      expect(actingSeat(controller)).toBe("p1");
    });
    expect(sent.filter((m) => m.type === "init")).toHaveLength(1);
    const requests = sent.filter((m) => m.type === "choose");
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) {
      if (request.type !== "choose") continue;
      expect(JSON.stringify(request)).not.toContain(SECRET);
      expect("defs" in request.input).toBe(false);
      expect("rules" in request.input).toBe(false);
      expect(request.input.seat).toBe("p2");
      for (const id of request.input.view.players.p1.hand) {
        expect(request.input.view.cards[id]!.defId).toBe(HIDDEN_DEF_ID);
      }
    }
  });

  it("matches the projection a bot gets in-process (same hidden-info shape)", () => {
    const state = createGame(OPTIONS.config, DECK_DEFS);
    const input = botInput(state, "p2", DECK_DEFS, { rng: botRng(1, "p2", state.seq) });
    const { worker, sent } = fakeWorker();
    const runner = createBotRunner("facil", { createWorker: () => worker });
    void runner.choose(input).catch(() => {});
    const request = sent[0]!;
    if (request.type !== "choose") throw new Error("expected choose");
    expect(request.input.defs).toEqual(input.defs);
    expect(request.input.view).toEqual(input.view);
    for (const id of input.view.players.p1.hand) {
      expect(request.input.view.cards[id]!.defId).toBe(HIDDEN_DEF_ID);
    }
    runner.dispose();
  });

  it("cancel terminates the worker and rejects the pending choose; the next one respawns", async () => {
    const created: ReturnType<typeof fakeWorker>[] = [];
    const runner = createBotRunner("facil", {
      createWorker: () => {
        const made = fakeWorker();
        created.push(made);
        return made.worker;
      },
    });
    const state = createGame(OPTIONS.config, DECK_DEFS);
    const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(1, "p1", state.seq) });
    await runner.choose(input); // warms the worker: its script is loaded and it answered
    const first = runner.choose(input);
    runner.cancel();
    await expect(first).rejects.toBeInstanceOf(BotCancelledError);
    expect(created[0]!.worker.terminated).toBe(true);
    const second = await runner.choose(input);
    expect(created).toHaveLength(2);
    expect(second.seat).toBe("p1");
  });

  it("cancel keeps a worker that has not answered yet: terminating it aborts the script fetch", async () => {
    const created: ReturnType<typeof fakeWorker>[] = [];
    const runner = createBotRunner("facil", {
      createWorker: () => {
        const made = fakeWorker();
        created.push(made);
        return made.worker;
      },
    });
    const state = createGame(OPTIONS.config, DECK_DEFS);
    const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(1, "p1", state.seq) });
    const first = runner.choose(input);
    runner.cancel();
    await expect(first).rejects.toBeInstanceOf(BotCancelledError);
    expect(created[0]!.worker.terminated).toBe(false);
    const second = await runner.choose(input);
    expect(created).toHaveLength(1);
    expect(second.seat).toBe("p1");
  });

  it("resends the request to a fresh worker when the worker script fails to load", async () => {
    const created: ReturnType<typeof fakeWorker>[] = [];
    const runner = createBotRunner("facil", {
      createWorker: () => {
        const made = fakeWorker();
        // The first worker never answers: its script failed to load (aborted fetch).
        if (created.length === 0) made.worker.postMessage = () => {};
        created.push(made);
        return made.worker;
      },
    });
    const state = createGame(OPTIONS.config, DECK_DEFS);
    const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(1, "p1", state.seq) });
    const chosen = runner.choose(input);
    const first = created[0]!.worker;
    first.onerror?.({ message: "load failed" });
    const intent = await chosen;
    expect(created).toHaveLength(2);
    expect(first.terminated).toBe(true);
    expect(intent.seat).toBe("p1");
  });

  it("falls back to the heuristic when the worker script cannot load offline (#997)", async () => {
    const created: ReturnType<typeof fakeWorker>[] = [];
    const runner = createBotRunner("facil", {
      createWorker: () => {
        const made = fakeWorker();
        // Offline under the service worker the lazy chunk runs without its bootstrap config.
        made.worker.postMessage = () => {};
        created.push(made);
        return made.worker;
      },
    });
    const state = createGame(OPTIONS.config, DECK_DEFS);
    const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(1, "p1", state.seq) });
    const chosen = runner.choose(input);
    created[0]!.worker.onerror?.({ message: "Missing worker bootstrap config" });
    const intent = await chosen;
    expect(created).toHaveLength(1);
    expect(intent).toEqual(heuristicBot.choose(input));
    expect(input.legal).toContainEqual(intent);
  });

  it("still surfaces a non-bootstrap worker error as a failure", async () => {
    const created: ReturnType<typeof fakeWorker>[] = [];
    const runner = createBotRunner("facil", {
      createWorker: () => {
        const made = fakeWorker();
        made.worker.postMessage = () => {};
        created.push(made);
        return made.worker;
      },
    });
    const state = createGame(OPTIONS.config, DECK_DEFS);
    const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(1, "p1", state.seq) });
    const chosen = runner.choose(input);
    created[0]!.worker.onerror?.({ message: "Simulated bot failure" });
    await expect(chosen).rejects.toThrow("Simulated bot failure");
  });

  it("the fallback gives the same move as calling the bot directly", async () => {
    const state = createGame(OPTIONS.config, DECK_DEFS);
    const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(5, "p1", state.seq) });
    const viaRunner = await createBotRunner("facil").choose(input);
    expect(viaRunner).toEqual(createBot("facil", 0).choose(input));
  });

  it.each(["facil", "normal", "dificil", "mestre"] as const)(
    "the worker runs level %s with the public pool and its budget",
    async (level) => {
      const config = duelConfigF2(5);
      const pool = poolFromConfig(config);
      const { worker, sent } = fakeWorker();
      const runner = createBotRunner(level, {
        defs: DECK_DEFS,
        pool,
        seed: 3,
        createWorker: () => worker,
      });
      const state = createGame(config, DECK_DEFS);
      const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(5, "p1", state.seq) });
      const started = Date.now();
      const intent = await runner.choose(input);
      expect(input.legal).toContainEqual(intent);
      if (level === "facil" || level === "normal") {
        expect(intent).toEqual(createBot(level, 3, { pool, defs: DECK_DEFS }).choose(input));
      }
      // O orçamento do nível é respeitado no worker (documentado em levels.ts).
      expect(Date.now() - started).toBeLessThan(10_000);
      expect(sent[0]).toMatchObject({ type: "init", pool, seed: 3 });
      runner.dispose();
    },
  );

  it("times out a hung worker and resolves with the best heuristic candidate", async () => {
    let created = 0;
    const worker: WorkerLike & { terminated: boolean } = {
      terminated: false,
      onmessage: null,
      onerror: null,
      postMessage() {},
      terminate() {
        worker.terminated = true;
      },
    };
    const runner = createBotRunner("normal", {
      defs: DECK_DEFS,
      timeoutMs: 30,
      createWorker: () => {
        created++;
        return worker;
      },
    });
    const state = createGame(OPTIONS.config, DECK_DEFS);
    const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(2, "p1", state.seq) });
    const intent = await runner.choose(input);
    expect(intent).toEqual(heuristicBot.choose(input));
    expect(input.legal).toContainEqual(intent);
    expect(worker.terminated).toBe(true);
    expect(created).toBe(1);
    expect(runner.timeoutMs).toBe(30);
    // O próximo pedido recria o worker.
    await runner.choose(input);
    expect(created).toBe(2);
    runner.dispose();
  });

  it("clears the timeout when the worker answers or is cancelled", async () => {
    const { worker } = fakeWorker();
    const runner = createBotRunner("facil", {
      defs: DECK_DEFS,
      timeoutMs: 50,
      createWorker: () => worker,
    });
    const state = createGame(OPTIONS.config, DECK_DEFS);
    const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(3, "p1", state.seq) });
    await runner.choose(input);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(runner.timeoutMs).toBe(50);
    runner.dispose();
  });

  it("tracks the bot deadline for the countdown", async () => {
    const controller = atP1Main();
    const runner = manualRunner();
    const withTimeout = Object.assign(runner, { timeoutMs: 1_200 });
    controller.attachBot("p2", withTimeout, { botSeed: 1 });
    expect(controller.getBotDeadline()).toBeNull();
    endP1Turn(controller);
    await vi.waitFor(() => expect(runner.requests.length).toBe(1));
    const deadline = controller.getBotDeadline();
    expect(deadline).not.toBeNull();
    expect(deadline!).toBeGreaterThan(Date.now() + 500);
    expect(deadline!).toBeLessThanOrEqual(Date.now() + 1_200);
    runner.requests[0]!.resolve(runner.requests[0]!.input.legal.find((i) => i.type !== "concede")!);
    await vi.waitFor(() => expect(controller.getBotDeadline()).toBeNull());
  });

  it("answers a single legal option at once, without asking the worker (#669)", async () => {
    const { worker, sent } = fakeWorker();
    const runner = createBotRunner("facil", { defs: DECK_DEFS, createWorker: () => worker });
    const state = createGame(OPTIONS.config, DECK_DEFS);
    const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(7, "p1", state.seq) });
    const only = input.legal.find((intent) => intent.type !== "concede")!;
    const concede = input.legal.filter((intent) => intent.type === "concede");
    const single = { ...input, legal: [only, ...concede] };
    const started = Date.now();
    await expect(runner.choose(single)).resolves.toEqual(only);
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(sent.filter((m) => m.type === "choose")).toHaveLength(0);
    runner.dispose();
  });

  it("a single-option answer can still be cancelled", async () => {
    const { worker } = fakeWorker();
    const runner = createBotRunner("facil", { defs: DECK_DEFS, createWorker: () => worker });
    const state = createGame(OPTIONS.config, DECK_DEFS);
    const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(7, "p1", state.seq) });
    const only = input.legal.find((intent) => intent.type !== "concede")!;
    const choice = runner.choose({ ...input, legal: [only] });
    runner.cancel();
    await expect(choice).rejects.toBeInstanceOf(BotCancelledError);
    runner.dispose();
  });

  it("has a default timeout and validates a custom one", () => {
    expect(createBotRunner("facil").timeoutMs).toBe(5_000);
    expect(() => createBotRunner("facil", { timeoutMs: 0 })).toThrow(/timeoutMs/);
  });

  it("a search level without a pool fails with the createBot message", async () => {
    const { worker } = fakeWorker();
    const runner = createBotRunner("dificil", { createWorker: () => worker });
    const state = createGame(OPTIONS.config, DECK_DEFS);
    const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(5, "p1", state.seq) });
    await expect(runner.choose(input)).rejects.toThrow(/card pool/);
    runner.dispose();
  });
});
