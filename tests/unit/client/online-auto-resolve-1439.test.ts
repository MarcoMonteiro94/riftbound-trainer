import { describe, expect, it, vi } from "vitest";
import type {
  CardDefinition,
  CardDefinitionMap,
  CardInstanceId,
  GameConfigInput,
  IntentInput,
  Seat,
} from "@/lib/sim/engine";
import {
  AUTO_RESOLVE_HOLD_MS,
  createAutoResolveMemory,
  createMatchController,
  createRemoteMatchController,
  type AutoResolvePacer,
  type MatchController,
  type RemoteMatchController,
} from "@/lib/sim/client";
import {
  MatchSession,
  PROTOCOL_VERSION,
  type ClientMessage,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import type { ConnectionStatus, OnlineConnection } from "@/lib/sim/online/connection";

/** #1439: Auto resolve na partida online, contando só a partir do estado confirmado. */

function card(
  id: string,
  type: CardDefinition["type"],
  domains: CardDefinition["domains"],
  extra: Partial<CardDefinition> = {},
): CardDefinition {
  return {
    id,
    name: id,
    type,
    domains,
    energyCost: 0,
    powerCost: [],
    tags: [],
    ...extra,
  };
}

const draw = (id: string, domain: "fury" | "mind", timing: "action" | "reaction") =>
  card(id, "spell", [domain], { timing, effect: { kind: "draw", amount: 1 } });

const DEFS: CardDefinitionMap = Object.fromEntries(
  [
    card("a-legend", "legend", ["fury"]),
    card("a-champion", "unit", ["fury"], { might: 1 }),
    card("b-legend", "legend", ["mind"]),
    card("b-champion", "unit", ["mind"], { might: 1 }),
    card("rune-fury", "rune", ["fury"]),
    card("rune-mind", "rune", ["mind"]),
    card("bf-1", "battlefield", []),
    card("bf-2", "battlefield", []),
    card("bf-3", "battlefield", []),
    draw("p1-spell", "fury", "action"),
    draw("p1-reaction", "fury", "reaction"),
    draw("p2-spell", "mind", "action"),
    card("p1-unit", "unit", ["fury"], { might: 1 }),
  ].map((def) => [def.id, def]),
);

const half = (a: string, b: string) => [...Array(3).fill(a), ...Array(3).fill(b)] as string[];

const CONFIG: GameConfigInput = {
  seed: 3,
  mode: "duel",
  firstPlayer: "p1",
  setup: "auto",
  players: {
    p1: {
      legend: "a-legend",
      champion: "a-champion",
      mainDeck: half("p1-spell", "p1-reaction"),
      runeDeck: Array.from({ length: 12 }, () => "rune-fury"),
      battlefields: ["bf-1", "bf-2", "bf-3"],
    },
    p2: {
      legend: "b-legend",
      champion: "b-champion",
      mainDeck: half("p2-spell", "p2-spell"),
      runeDeck: Array.from({ length: 12 }, () => "rune-mind"),
      battlefields: ["bf-1", "bf-2", "bf-3"],
    },
  },
};

/** p1 holds only units: nothing to answer with on the Chain. */
const NO_ANSWER: GameConfigInput = {
  ...CONFIG,
  players: {
    ...CONFIG.players,
    p1: { ...CONFIG.players.p1, mainDeck: half("p1-unit", "p1-unit") },
  },
};

function playOf(controller: MatchController, seat: Seat, defId: string): IntentInput {
  const state = controller.getState();
  const intent = controller
    .legalIntents(seat)
    .find((i) => i.type === "playCard" && state.cards[i.cardId as CardInstanceId]?.defId === defId);
  if (!intent) throw new Error(`no ${defId} to play`);
  return intent;
}

/** The intents that reach `seat`'s Main Phase. */
function prefix(seat: Seat, config: GameConfigInput): IntentInput[] {
  const local = createMatchController({ config, defs: DEFS, viewer: "p1" });
  const intents: IntentInput[] = [];
  for (let guard = 0; guard < 100; guard += 1) {
    const state = local.getState();
    if (state.turn.phase === "main" && state.turn.turnPlayer === seat) return intents;
    const legal = (["p1", "p2"] as const).flatMap((s) =>
      local.legalIntents(s).filter((i) => i.type !== "concede"),
    );
    const next =
      legal.find((i) => i.type === "mulligan") ??
      legal.find((i) => i.type === "startGame") ??
      legal.find((i) => i.type === "endTurn") ??
      legal.find((i) => i.type === "passPriority") ??
      legal[0]!;
    expect(local.dispatch(next).ok).toBe(true);
    intents.push(next);
  }
  throw new Error(`never reached ${seat} main`);
}

class FakeConnection implements OnlineConnection {
  status: ConnectionStatus = "connected";
  readonly sent: ClientMessage[] = [];
  send(message: ClientMessage): boolean {
    if (this.status !== "connected") return false;
    this.sent.push(message);
    return true;
  }
  close(): void {
    this.status = "closed";
  }
  dispose(): void {
    this.status = "closed";
  }
}

function manualPacer() {
  const queue: { run: () => void; holdMs: number | undefined; done: boolean }[] = [];
  const pacer: AutoResolvePacer = {
    schedule(run, holdMs) {
      const item = { run, holdMs, done: false };
      queue.push(item);
      return () => {
        item.done = true;
      };
    },
  };
  const live = () => queue.filter((item) => !item.done);
  return {
    pacer,
    holds: () => live().map((item) => item.holdMs),
    pending: () => live().length,
    release() {
      for (const item of live()) {
        item.done = true;
        item.run();
      }
    },
    scheduled: () => queue.length,
  };
}

function setup(
  options: {
    turn?: Seat;
    practice?: boolean;
    mode?: "off" | "on" | "hold";
    config?: GameConfigInput;
  } = {},
) {
  const config = options.config ?? CONFIG;
  const session = MatchSession.fromConfig(config, DEFS, undefined, {
    initialIntents: prefix(options.turn ?? "p1", config),
    ...(options.practice ? { practice: true } : {}),
  });
  const connection = new FakeConnection();
  const memory = createAutoResolveMemory();
  const manual = manualPacer();
  let intentNumber = 0;
  const make = (initial: MatchSnapshot = session.snapshotFor("p1")) => {
    const controller = createRemoteMatchController({
      connection,
      roomCode: "ROOM2345",
      seat: "p1",
      initial,
      autoResolveMemory: memory,
    });
    controller.setAutoResolvePacer(manual.pacer);
    controller.setAutoResolveMode(options.mode ?? "on");
    return controller;
  };
  const controller = make();

  /** The server applies an intent and both pushes the new state to `target`. */
  const apply = (seat: Seat, intent: IntentInput, target = controller) => {
    const before = session.snapshotFor("p1").seq;
    const result = session.apply(seat, {
      intentId: `i${(intentNumber += 1)}`,
      expectedSeq: before,
      intent,
    });
    expect(result.ok, JSON.stringify(intent)).toBe(true);
    target.applyServerMessage(stateMessage(session.snapshotFor("p1")));
  };
  /** Sends the card from p1's hand and lets the server confirm it. */
  const cast = (defId: string) => {
    const intent = playOf(controller, "p1", defId);
    expect(controller.dispatch(intent).ok).toBe(true);
    apply("p1", intent);
  };
  const passes = () =>
    connection.sent.filter((m) => m.type === "intent" && m.intent.type === "passPriority");
  return { session, connection, controller, manual, memory, make, apply, cast, passes };
}

function stateMessage(snapshot: MatchSnapshot): ServerMessage {
  return {
    type: "state",
    v: PROTOCOL_VERSION,
    matchId: snapshot.matchId,
    seq: snapshot.seq,
    view: snapshot.view,
    legal: snapshot.legal,
    defsAdded: {},
    entry: snapshot.log.at(-1)!,
    clocks: snapshot.clocks,
    presence: snapshot.presence,
    rematch: snapshot.rematch,
    history: snapshot.history,
  };
}

const welcome = (snapshot: MatchSnapshot) =>
  ({ type: "welcome", v: PROTOCOL_VERSION, seat: "p1", snapshot }) as unknown as ServerMessage;

const top = (controller: RemoteMatchController) => controller.getState().chain.items.at(-1)!;

describe("Auto resolve online (#1439)", () => {
  it("Off keeps your own item waiting", () => {
    const t = setup({ mode: "off" });
    t.cast("p1-spell");
    expect(t.controller.getAutoResolveTriggers()).toBe(false);
    expect(t.controller.getAutoPass()).toBeNull();
    expect(t.manual.scheduled()).toBe(0);
    expect(t.passes()).toHaveLength(0);
  });

  it("On counts only after the server confirms, then sends one pass", () => {
    const t = setup();
    const intent = playOf(t.controller, "p1", "p1-spell");
    t.controller.dispatch(intent);
    expect(t.manual.pending()).toBe(0);
    t.apply("p1", intent);
    expect(t.manual.holds()).toEqual([undefined]);
    expect(t.controller.getAutoPass()).toMatchObject({
      itemId: top(t.controller).id,
      kind: "resolving",
    });
    t.manual.release();
    expect(t.passes()).toHaveLength(1);
    expect(t.passes()[0]).toMatchObject({ expectedSeq: t.controller.getState().seq });
    expect(t.controller.getAutoPass()).toBeNull();
    expect(t.manual.pending()).toBe(0);
    // Presence, clocks and a late state do not restart the count for the same state.
    const snapshot = t.session.snapshotFor("p1");
    t.controller.applyServerMessage({
      type: "presence",
      v: PROTOCOL_VERSION,
      presence: snapshot.presence,
    } as ServerMessage);
    t.controller.applyServerMessage(stateMessage(snapshot));
    expect(t.manual.pending()).toBe(0);
    expect(t.passes()).toHaveLength(1);
  });

  it("a Resolve click before the server confirms does not send a second pass", () => {
    const t = setup();
    t.cast("p1-spell");
    let changes = 0;
    t.controller.subscribe(() => (changes += 1));
    t.manual.release();
    expect(changes).toBeGreaterThan(0);
    const click = t.controller.dispatch({ type: "passPriority", seat: "p1" });
    expect(click).toEqual({ ok: true, queued: true });
    expect(t.passes()).toHaveLength(1);
  });

  it("a Resolve click 6 seconds after an unanswered pass sends another one", () => {
    vi.useFakeTimers();
    try {
      const t = setup();
      t.cast("p1-spell");
      t.manual.release();
      vi.advanceTimersByTime(4_000);
      t.controller.dispatch({ type: "passPriority", seat: "p1" });
      expect(t.passes()).toHaveLength(1);
      vi.advanceTimersByTime(2_000);
      t.controller.dispatch({ type: "passPriority", seat: "p1" });
      expect(t.passes()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Hold gives 2 seconds and a held item waits for Resolve", () => {
    const t = setup({ mode: "hold" });
    t.cast("p1-spell");
    expect(t.manual.holds()).toEqual([AUTO_RESOLVE_HOLD_MS]);
    expect(t.controller.getAutoPass()).toMatchObject({ kind: "hold", delayMs: 2000 });
    expect(t.controller.holdAutoResolve()).toBe(true);
    expect(t.controller.getAutoPass()).toBeNull();
    t.manual.release();
    t.controller.setAutoResolveMode("on");
    expect(t.manual.pending()).toBe(0);
    expect(t.passes()).toHaveLength(0);
  });

  it("answering during Hold cancels the count and starts one for the answer", () => {
    const t = setup({ mode: "hold" });
    t.cast("p1-spell");
    const first = top(t.controller).id;
    t.controller.setAutoResolveResponding(true);
    expect(t.controller.getAutoPass()).toMatchObject({ itemId: first, paused: true });
    expect(t.manual.pending()).toBe(0);
    const intent = playOf(t.controller, "p1", "p1-reaction");
    t.controller.dispatch(intent);
    expect(t.controller.getAutoPass()).toBeNull();
    t.controller.setAutoResolveResponding(false);
    expect(t.manual.pending()).toBe(0);
    t.apply("p1", intent);
    expect(top(t.controller).id).not.toBe(first);
    expect(t.controller.getAutoPass()).toMatchObject({ itemId: top(t.controller).id });
    expect(t.passes()).toHaveLength(0);
  });

  it("a pause (modal or hidden tab) stops the count and it starts over", () => {
    const t = setup();
    t.cast("p1-spell");
    t.controller.setAutoResolvePaused(true);
    t.manual.release();
    expect(t.passes()).toHaveLength(0);
    t.controller.setAutoResolvePaused(false);
    expect(t.manual.pending()).toBe(1);
  });

  it.each(["on", "hold"] as const)(
    "%s: an opponent's item always waits for you, even with no legal answer",
    (mode) => {
      const t = setup({ turn: "p2", mode, config: NO_ANSWER });
      const state = t.session.state;
      const play = t.session
        .snapshotFor("p2")
        .legal.find(
          (i) =>
            i.type === "playCard" && state.cards[i.cardId as CardInstanceId]?.defId === "p2-spell",
        ) as IntentInput;
      t.apply("p2", play);
      t.apply("p2", { type: "passPriority", seat: "p2" });
      expect(t.controller.getState().chain.priority).toBe("p1");
      expect(top(t.controller).controller).toBe("p2");
      expect(t.controller.legalIntents("p1").some((i) => i.type === "playCard")).toBe(false);
      expect(t.controller.getAutoPass()).toBeNull();
      expect(t.manual.scheduled()).toBe(0);
      expect(t.passes()).toHaveLength(0);
    },
  );

  it("reconnecting in the middle of a count starts over and never sends twice", () => {
    const t = setup();
    t.cast("p1-spell");
    t.connection.status = "reconnecting";
    t.controller.connectionLost();
    expect(t.controller.getAutoPass()).toBeNull();
    t.connection.status = "connected";
    // Open again, but the server has not resumed the seat: nothing is counted yet.
    t.controller.setAutoResolvePaused(false);
    expect(t.manual.pending()).toBe(0);
    t.controller.applyServerMessage(welcome(t.session.snapshotFor("p1")));
    expect(t.manual.pending()).toBe(1);
    t.manual.release();
    expect(t.passes()).toHaveLength(1);
    t.controller.connectionLost();
    t.controller.applyServerMessage(welcome(t.session.snapshotFor("p1")));
    t.manual.release();
    expect(t.passes()).toHaveLength(1);
  });

  it("a new controller for the same match remembers the pass it sent and the held item", () => {
    const sent = setup();
    sent.cast("p1-spell");
    sent.manual.release();
    sent.make();
    sent.manual.release();
    expect(sent.passes()).toHaveLength(1);

    const held = setup({ mode: "hold" });
    held.cast("p1-spell");
    held.controller.holdAutoResolve();
    const next = held.make();
    expect(next.getAutoPass()).toBeNull();
  });

  it("does not send again when the server rejects the automatic pass", () => {
    const t = setup();
    t.cast("p1-spell");
    t.manual.release();
    const pass = t.passes()[0] as { intentId: string };
    t.controller.applyServerMessage({
      type: "rejected",
      v: PROTOCOL_VERSION,
      intentId: pass.intentId,
      code: "not_your_turn",
      message: "It is not your turn.",
      seq: t.controller.getState().seq,
    });
    expect(t.manual.pending()).toBe(0);
    expect(t.passes()).toHaveLength(1);
  });

  it("counts again when your own move is rejected", () => {
    const t = setup();
    t.cast("p1-spell");
    t.controller.dispatch(playOf(t.controller, "p1", "p1-reaction"));
    expect(t.manual.pending()).toBe(0);
    const sent = t.connection.sent.at(-1) as { intentId: string };
    t.controller.applyServerMessage({
      type: "rejected",
      v: PROTOCOL_VERSION,
      intentId: sent.intentId,
      code: "invalid_intent",
      message: "That move is not legal right now.",
      seq: t.controller.getState().seq,
    });
    expect(t.manual.pending()).toBe(1);
  });

  it("an Undo in a practice room is not undone by an automatic pass", () => {
    const t = setup({ practice: true });
    t.cast("p1-spell");
    t.manual.release();
    t.apply("p1", { type: "passPriority", seat: "p1" });
    const undone = t.session.undo({
      intentId: "u1",
      expectedSeq: t.session.snapshotFor("p1").seq,
    });
    expect(undone.ok).toBe(true);
    t.controller.applyServerMessage({
      type: "stateSync",
      v: PROTOCOL_VERSION,
      snapshot: t.session.snapshotFor("p1"),
    });
    expect(top(t.controller).controller).toBe("p1");
    expect(t.controller.getState().chain.priority).toBe("p1");
    expect(t.controller.getAutoPass()).toBeNull();
    expect(t.manual.pending()).toBe(0);
  });
});
