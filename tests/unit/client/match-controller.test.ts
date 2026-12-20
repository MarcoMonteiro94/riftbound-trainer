import { describe, expect, it, vi } from "vitest";
import {
  applyIntent,
  createGame,
  hashState,
  HIDDEN_DEF_ID,
  legalIntents,
  projectState,
  replay,
  SEATS,
  type Intent,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import {
  createMatchController,
  type MatchController,
  type MatchControllerOptions,
} from "@/lib/sim/client";
import { DECK_DEFS, duelConfig } from "@/lib/sim/client/fixtures/decks";

const OPTIONS: MatchControllerOptions = {
  config: duelConfig(7),
  defs: DECK_DEFS,
  viewer: "p1",
};

/** The deterministic seat to play now: p1 first during the simultaneous mulligan (#1030). */
function actingSeat(controller: MatchController): Seat {
  const seats = SEATS.filter((seat) =>
    controller.legalIntents(seat).some((intent) => intent.type !== "concede"),
  );
  expect(seats.length).toBeGreaterThanOrEqual(1);
  if (controller.getState().turn.phase === "mulligan") expect(seats.length).toBeLessThanOrEqual(2);
  else expect(seats).toHaveLength(1);
  return seats[0]!;
}

/** The deterministic bot's pick for whoever acts: keep the hand, prefer playCard. */
function pick(controller: MatchController): IntentInput {
  const options = controller
    .legalIntents(actingSeat(controller))
    .filter((intent) => intent.type !== "concede");
  return (
    options.find((o) => o.type === "mulligan" && o.cardIds.length === 0) ??
    options.find((o) => o.type === "playCard") ??
    options[0]!
  );
}

function step(controller: MatchController, times = 1): IntentInput[] {
  const sent: IntentInput[] = [];
  for (let i = 0; i < times; i++) {
    const intent = pick(controller);
    expect(controller.dispatch(intent)).toEqual({ ok: true });
    sent.push(intent);
  }
  return sent;
}

describe("createMatchController", () => {
  it("starts at createGame and exposes the full state, views and legal intents", () => {
    const controller = createMatchController(OPTIONS);
    const state = createGame(OPTIONS.config, DECK_DEFS);
    expect(controller.getState()).toEqual(state);
    expect(controller.getView("p2")).toEqual(projectState(state, "p2"));
    expect(controller.legalIntents("p1")).toEqual(legalIntents(state, "p1", DECK_DEFS));
    expect(controller.viewer).toBe("p1");
    expect(controller.getLog()).toEqual([]);
    expect(controller.canUndo()).toBe(false);
    expect(controller.canRedo()).toBe(false);
  });

  it("dispatch applies the intent, records it with its events and notifies listeners", () => {
    const controller = createMatchController(OPTIONS);
    const listener = vi.fn();
    controller.subscribe(listener);
    const intent = pick(controller);
    const expected = applyIntent(controller.getState(), intent, DECK_DEFS);

    expect(controller.dispatch(intent)).toEqual({ ok: true });
    expect(controller.getState()).toEqual(expected.state);
    expect(controller.getLog()).toMatchObject([
      { intent: expected.intent, events: expected.events },
    ]);
    expect(controller.getEvents()).toEqual(expected.events);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("subscribe returns an unsubscribe", () => {
    const controller = createMatchController(OPTIONS);
    const listener = vi.fn();
    const unsubscribe = controller.subscribe(listener);
    unsubscribe();
    step(controller);
    expect(listener).not.toHaveBeenCalled();
  });

  it("matches replaying its log from the config", () => {
    const controller = createMatchController(OPTIONS);
    step(controller, 12);
    const replayed = replay(
      OPTIONS.config,
      controller.getLog().map((entry) => entry.intent as Intent),
      DECK_DEFS,
    );
    expect(hashState(controller.getState())).toBe(hashState(replayed.state));
    expect(controller.getEvents()).toEqual(replayed.events);
  });
});

describe("dispatch of an illegal intent", () => {
  it("returns { ok: false, error.code } and changes no state, log or listener", () => {
    const controller = createMatchController(OPTIONS);
    step(controller, 3);
    const listener = vi.fn();
    controller.subscribe(listener);
    const before = controller.getState();
    const log = controller.getLog();
    const version = controller.getVersion();

    const result = controller.dispatch({ type: "endTurn", seat: "p2" });
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("not_your_turn");
    expect(typeof result.error?.message).toBe("string");

    expect(controller.getState()).toBe(before);
    expect(controller.getLog()).toBe(log);
    expect(controller.getVersion()).toBe(version);
    expect(listener).not.toHaveBeenCalled();
  });

  it("turns a schema failure into invalid_intent instead of throwing", () => {
    const controller = createMatchController(OPTIONS);
    const result = controller.dispatch({ type: "nope", seat: "p1" } as unknown as IntentInput);
    expect(result).toMatchObject({ ok: false, error: { code: "invalid_intent" } });
  });

  it("keeps the redo branch", () => {
    const controller = createMatchController(OPTIONS);
    step(controller, 5);
    controller.undo();
    expect(controller.canRedo()).toBe(true);
    expect(controller.dispatch({ type: "endTurn", seat: "p2" })).toMatchObject({ ok: false });
    expect(controller.canRedo()).toBe(true);
  });
});

describe("undo / redo", () => {
  it("after 5 intents, undo() + redo() gives a state with the same hashState", () => {
    const controller = createMatchController(OPTIONS);
    step(controller, 5);
    const hash = hashState(controller.getState());
    const log = controller.getLog();

    expect(controller.undo()).toBe(true);
    expect(hashState(controller.getState())).not.toBe(hash);
    expect(controller.redo()).toBe(true);
    expect(hashState(controller.getState())).toBe(hash);
    expect(controller.getLog()).toEqual(log);
    expect(controller.canRedo()).toBe(false);
  });

  it("with opponent intents between two human intents, undo goes back to before the last human one", () => {
    const controller = createMatchController(OPTIONS);
    // Seed 7: p1 keeps, p2 keeps, p1 starts the game.
    const sent = step(controller, 3);
    expect(sent.map((intent) => intent.seat)).toEqual(["p1", "p2", "p1"]);

    const listener = vi.fn();
    controller.subscribe(listener);
    expect(controller.undo()).toBe(true);
    const expected = replay(OPTIONS.config, sent.slice(0, 2), DECK_DEFS);
    expect(controller.getLog()).toHaveLength(2);
    expect(hashState(controller.getState())).toBe(hashState(expected.state));
    expect(controller.getEvents()).toEqual(expected.events);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("undo skips the opponent intents that came after the last human intent", () => {
    const controller = createMatchController(OPTIONS);
    const sent = step(controller, 2); // p1 keeps, then p2 (the bot) keeps
    expect(sent.map((intent) => intent.seat)).toEqual(["p1", "p2"]);

    expect(controller.undo()).toBe(true);
    expect(controller.getLog()).toEqual([]);
    expect(hashState(controller.getState())).toBe(hashState(createGame(OPTIONS.config, DECK_DEFS)));
    // Redo brings back the human intent and the opponent's reply together.
    expect(controller.redo()).toBe(true);
    expect(controller.getLog().map((entry) => entry.intent.seat)).toEqual(["p1", "p2"]);
  });

  it("undo drops every opponent intent after the human one, not just the last intent", () => {
    const controller = createMatchController({ ...OPTIONS, viewer: "p2" });
    // p1 keeps, p2 keeps, p1 starts, then p1 acts in their turn: p2's keep is the cut.
    const sent = step(controller, 4);
    expect(sent.map((intent) => intent.seat)).toEqual(["p1", "p2", "p1", "p1"]);
    expect(controller.undo()).toBe(true);
    expect(controller.getLog()).toHaveLength(1);
    expect(controller.canUndo()).toBe(false);
  });

  it("several undos walk back one human intent at a time, then redo walks forward", () => {
    const controller = createMatchController(OPTIONS);
    step(controller, 8);
    const hashes: string[] = [];
    while (controller.canUndo()) {
      hashes.push(hashState(controller.getState()));
      controller.undo();
    }
    expect(controller.getLog()).toEqual([]);
    expect(hashState(controller.getState())).toBe(hashState(createGame(OPTIONS.config, DECK_DEFS)));
    expect(controller.undo()).toBe(false);
    for (const hash of hashes.reverse()) {
      expect(controller.redo()).toBe(true);
      expect(hashState(controller.getState())).toBe(hash);
    }
    expect(controller.redo()).toBe(false);
  });

  it("a concession is final: it cannot be undone, even before the bot plays", () => {
    const controller = createMatchController(OPTIONS);
    step(controller, 3);
    expect(controller.canUndo()).toBe(true);
    expect(controller.dispatch({ type: "concede", seat: "p1" })).toEqual({ ok: true });
    expect(controller.getState().status).toMatchObject({ kind: "finished", winner: "p2" });
    expect(controller.canUndo()).toBe(false);
    expect(controller.undo()).toBe(false);
    expect(controller.getLog()).toHaveLength(4);
  });

  it("cannot undo when the viewer has not acted", () => {
    const controller = createMatchController({ ...OPTIONS, viewer: "p2" });
    step(controller, 1); // p1's mulligan
    expect(controller.canUndo()).toBe(false);
    expect(controller.undo()).toBe(false);
    expect(controller.getLog()).toHaveLength(1);
  });

  it("dispatch after undo clears redo", () => {
    const controller = createMatchController(OPTIONS);
    step(controller, 5);
    controller.undo();
    expect(controller.canRedo()).toBe(true);
    step(controller, 1);
    expect(controller.canRedo()).toBe(false);
    expect(controller.redo()).toBe(false);
  });

  it("does not undo past the initial intents", () => {
    const prefix = [
      { type: "mulligan", seat: "p1", cardIds: [] },
      { type: "mulligan", seat: "p2", cardIds: [] },
      { type: "startGame", seat: "p1" },
    ] satisfies IntentInput[];
    const controller = createMatchController({ ...OPTIONS, initialIntents: prefix });
    expect(controller.getLog()).toHaveLength(3);
    expect(controller.canUndo()).toBe(false);
    step(controller, 1);
    expect(controller.undo()).toBe(true);
    expect(controller.getLog()).toHaveLength(3);
    expect(hashState(controller.getState())).toBe(
      hashState(replay(OPTIONS.config, prefix, DECK_DEFS).state),
    );
  });

  it("bumps the version on every change", () => {
    const controller = createMatchController(OPTIONS);
    const v0 = controller.getVersion();
    step(controller, 2);
    const v1 = controller.getVersion();
    controller.undo();
    const v2 = controller.getVersion();
    controller.redo();
    expect(new Set([v0, v1, v2, controller.getVersion()]).size).toBe(4);
  });
});

describe("history timeline", () => {
  it("groups each viewer intent with the replies that follow and exposes its position", () => {
    const controller = createMatchController(OPTIONS);
    expect(controller.getHistory()).toEqual({ steps: [], position: 0, total: 0 });
    step(controller, 3); // p1 keeps, p2 keeps, p1 starts
    const history = controller.getHistory();
    expect(history.total).toBe(2);
    expect(history.position).toBe(2);
    expect(history.steps[0]!.entries.map((entry) => entry.intent.seat)).toEqual(["p1", "p2"]);
    expect(history.steps[1]!.entries.map((entry) => entry.intent.seat)).toEqual(["p1"]);
    expect(history.steps.map((s) => s.applied)).toEqual([true, true]);
    expect(history.steps.map((s) => s.current)).toEqual([false, true]);
  });

  it("rewinds and advances to any step with the same deterministic replay", () => {
    const controller = createMatchController(OPTIONS);
    step(controller, 8);
    const history = controller.getHistory();
    expect(history.total).toBeGreaterThan(2);
    const finalHash = hashState(controller.getState());
    const finalLog = controller.getLog();

    expect(controller.goToStep(0)).toBe(true);
    const first = controller.getHistory().steps[0]!;
    expect(controller.getLog()).toEqual(first.entries);
    const expectedFirst = replay(
      OPTIONS.config,
      first.entries.map((entry) => entry.intent as Intent),
      DECK_DEFS,
    );
    expect(hashState(controller.getState())).toBe(hashState(expectedFirst.state));
    expect(controller.getHistory().position).toBe(1);
    expect(controller.getHistory().steps[0]!.current).toBe(true);
    expect(controller.getHistory().steps[1]!.applied).toBe(false);
    expect(controller.canRedo()).toBe(true);

    expect(controller.goToStep(history.total - 1)).toBe(true);
    expect(hashState(controller.getState())).toBe(finalHash);
    expect(controller.getLog()).toEqual(finalLog);
    expect(controller.getHistory().position).toBe(history.total);
    expect(controller.canRedo()).toBe(false);
    expect(controller.goToStep(history.total)).toBe(false);
    expect(controller.goToStep(-1)).toBe(false);
  });

  it("keeps the scenario baseline out of the timeline", () => {
    const prefix = [
      { type: "mulligan", seat: "p1", cardIds: [] },
      { type: "mulligan", seat: "p2", cardIds: [] },
      { type: "startGame", seat: "p1" },
    ] satisfies IntentInput[];
    const controller = createMatchController({ ...OPTIONS, initialIntents: prefix });
    const baselineHash = hashState(controller.getState());
    expect(controller.getHistory().total).toBe(0);
    step(controller, 1);
    const history = controller.getHistory();
    expect(history.total).toBe(1);
    expect(history.steps[0]!.entries).toHaveLength(1);
    expect(controller.getLog()).toHaveLength(4);
    expect(controller.goToStep(0)).toBe(true);
    expect(controller.getHistory().position).toBe(1);
    controller.undo();
    expect(controller.getLog()).toHaveLength(3);
    expect(hashState(controller.getState())).toBe(baselineHash);
    expect(controller.getHistory().position).toBe(0);
  });

  it("drops the future steps when a new intent is dispatched after a rewind", () => {
    const controller = createMatchController(OPTIONS);
    step(controller, 5);
    const before = controller.getHistory();
    expect(before.total).toBeGreaterThan(1);
    controller.goToStep(0);
    expect(controller.canRedo()).toBe(true);
    step(controller, 1);
    const after = controller.getHistory();
    expect(controller.canRedo()).toBe(false);
    expect(after.total).toBeLessThan(before.total);
    expect(after.steps.every((s) => s.applied)).toBe(true);
    const replayed = replay(
      OPTIONS.config,
      controller.getLog().map((entry) => entry.intent as Intent),
      DECK_DEFS,
    );
    expect(hashState(controller.getState())).toBe(hashState(replayed.state));
  });

  it("a concession cannot be rewound through the timeline", () => {
    const controller = createMatchController(OPTIONS);
    step(controller, 3);
    expect(controller.dispatch({ type: "concede", seat: "p1" })).toEqual({ ok: true });
    const state = controller.getState();
    expect(controller.goToStep(0)).toBe(false);
    expect(controller.getState()).toBe(state);
    expect(controller.canUndo()).toBe(false);
  });
});

describe("getView", () => {
  it("getView(p2) contains no defId of a card in p1's hand", () => {
    const controller = createMatchController(OPTIONS);
    step(controller, 4);
    const state = controller.getState();
    const hand = state.players.p1.hand;
    expect(hand.length).toBeGreaterThan(0);

    const view = controller.getView("p2");
    const text = JSON.stringify(view);
    for (const cid of hand) expect(text).not.toMatch(new RegExp(`\\b${cid}\\b`));
    for (const handle of view.players.p1.hand) {
      expect(view.cards[handle]!.defId).toBe(HIDDEN_DEF_ID);
    }
    // No card p2 can see carries a defId that only sits in p1's hand.
    const handDefs = new Set(hand.map((cid) => state.cards[cid]!.defId));
    const visibleDefs = new Set(
      Object.values(state.cards)
        .filter((card) => !hand.includes(card.id))
        .filter((card) => view.cards[card.id] !== undefined)
        .map((card) => card.defId),
    );
    const privateDefs = [...handDefs].filter((defId) => !visibleDefs.has(defId));
    expect(privateDefs.length).toBeGreaterThan(0);
    for (const defId of privateDefs) expect(text).not.toContain(`"${defId}"`);
  });

  it("is the projection of the current state and is cached until it changes", () => {
    const controller = createMatchController(OPTIONS);
    step(controller, 3);
    const view = controller.getView("p2");
    expect(view).toEqual(projectState(controller.getState(), "p2"));
    expect(controller.getView("p2")).toBe(view);
    step(controller, 1);
    expect(controller.getView("p2")).not.toBe(view);
  });
});

describe("undo in the interactive setup (#606)", () => {
  const SETUP: MatchControllerOptions = {
    ...OPTIONS,
    config: { ...duelConfig(7), setup: "interactive" },
  };

  it("cannot go back across the reveal of the secret battlefield picks", () => {
    const controller = createMatchController(SETUP);
    expect(controller.dispatch({ type: "chooseBattlefield", seat: "p2", index: 2 }).ok).toBe(true);
    expect(controller.dispatch({ type: "chooseBattlefield", seat: "p1", index: 0 }).ok).toBe(true);
    expect(controller.getState().turn.phase).toBe("turnOrder");
    // The pick that revealed both battlefields is locked: nothing before the reveal is undoable.
    expect(controller.canUndo()).toBe(false);
    expect(controller.undo()).toBe(false);
    expect(controller.getState().turn.phase).toBe("turnOrder");
  });
});
