import { describe, expect, it } from "vitest";
import { starterMatchSetup } from "@/lib/sim/cards";
import { hashState, type IntentInput, type Seat } from "@/lib/sim/engine";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import {
  MatchSession,
  MemoryOnlineStore,
  PROTOCOL_VERSION,
  type ClientMessage,
  type HistoryProgress,
  type MatchSnapshot,
  type RoomView,
  type ServerMessage,
} from "@/lib/sim/online";
import { RoomManager, type RoomConnection, type RoomManagerOptions } from "@/server/online/rooms";

const V = PROTOCOL_VERSION;

class TestConnection implements RoomConnection {
  readonly accountId: string;
  readonly id: string;
  readonly messages: ServerMessage[] = [];
  readonly closed: { code?: number; reason?: string }[] = [];

  constructor(id: string, accountId = `test-${id}`) {
    this.id = id;
    this.accountId = accountId;
  }

  send(message: ServerMessage): void {
    this.messages.push(message);
  }

  close(code?: number, reason?: string): void {
    this.closed.push({ code, reason });
  }
}

interface LatestWire {
  readonly matchId: string;
  readonly seq: number;
  readonly view: MatchSnapshot["view"];
  readonly legal: readonly IntentInput[];
  readonly log: MatchSnapshot["log"];
  readonly history: MatchSnapshot["history"];
  readonly clocks: MatchSnapshot["clocks"];
  readonly practice: boolean;
  readonly snapshotSeq: number | null;
}

function fromSnapshot(snapshot: MatchSnapshot): LatestWire {
  return {
    matchId: snapshot.matchId,
    seq: snapshot.seq,
    view: snapshot.view,
    legal: snapshot.legal,
    log: snapshot.log,
    history: snapshot.history,
    clocks: snapshot.clocks,
    practice: snapshot.practice,
    snapshotSeq: snapshot.seq,
  };
}

function latest(connection: TestConnection): LatestWire | null {
  const state: { current: LatestWire | null } = { current: null };
  for (const message of connection.messages) {
    if (message.type === "welcome" && message.snapshot !== undefined) {
      state.current = fromSnapshot(message.snapshot);
    } else if (message.type === "matchStart") {
      state.current = fromSnapshot(message.snapshot);
    } else if (message.type === "state") {
      const previous = state.current;
      state.current = {
        matchId: message.matchId,
        seq: message.seq,
        view: message.view,
        legal: message.legal,
        log: [...(previous?.log ?? []), message.entry],
        history: message.history ??
          previous?.history ?? { canUndo: false, canRedo: false, position: 0, total: 0 },
        clocks: message.clocks,
        practice: previous?.practice ?? false,
        snapshotSeq: null,
      };
    } else if (message.type === "stateSync") {
      state.current = fromSnapshot(message.snapshot);
    }
  }
  return state.current;
}

function hello(
  action: "create" | "join" | "resume" | "spectate",
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, ...extra };
}

function pickSetupIntent(legal: readonly IntentInput[]): IntentInput | null {
  const candidates = legal.filter((intent) => intent.type !== "concede");
  return (
    candidates.find((intent) => intent.type === "passPriority") ??
    candidates.find((intent) => intent.type === "passFocus") ??
    candidates.find((intent) => intent.type === "decide") ??
    candidates.find((intent) => intent.type === "mulligan" && intent.cardIds.length === 0) ??
    candidates.find((intent) => intent.type === "chooseTurnOrder" && intent.order === "first") ??
    candidates.find((intent) => intent.type === "chooseTurnOrder") ??
    candidates.find((intent) => intent.type === "startGame") ??
    candidates.find((intent) => intent.type === "chooseBattlefield") ??
    candidates.find((intent) => intent.type === "endTurn") ??
    null
  );
}

function isP1Main(current: LatestWire): boolean {
  return (
    current.view.status.kind === "playing" &&
    current.view.turn.phase === "main" &&
    current.view.turn.turnPlayer === "p1"
  );
}

async function sendIntent(
  manager: RoomManager,
  connection: TestConnection,
  current: LatestWire,
  intent: IntentInput,
  intentId: string,
): Promise<void> {
  await manager.handleMessage(connection, {
    type: "intent",
    v: V,
    intentId,
    expectedSeq: current.seq,
    intent,
  });
}

async function driveToP1Main(
  manager: RoomManager,
  p1: TestConnection,
  p2: TestConnection,
): Promise<LatestWire> {
  let counter = 0;
  for (let step = 0; step < 60; step += 1) {
    const p1State = latest(p1);
    if (p1State !== null && isP1Main(p1State)) return p1State;
    for (const [connection, state] of [
      [p1, p1State],
      [p2, latest(p2)],
    ] as const) {
      if (state === null) continue;
      const pick = pickSetupIntent(state.legal);
      if (pick === null) continue;
      await sendIntent(manager, connection, state, pick, `drive-${counter++}`);
      break;
    }
  }
  throw new Error("Setup did not reach the p1 main phase");
}

interface PracticeFixture {
  readonly manager: RoomManager;
  readonly store: MemoryOnlineStore;
  readonly p1: TestConnection;
  readonly p2: TestConnection;
  readonly spectator: TestConnection;
  readonly code: string;
  readonly token1: string;
  readonly token2: string;
  readonly room: RoomView;
}

async function createPracticeRoom(
  options: {
    readonly practice?: boolean;
    readonly manager?: RoomManager;
    readonly store?: MemoryOnlineStore;
    readonly now?: () => number;
    readonly schedule?: RoomManagerOptions["schedule"];
    readonly actionTimeoutMs?: number;
  } = {},
): Promise<PracticeFixture> {
  const store = options.store ?? new MemoryOnlineStore({ now: () => 1_000 });
  const manager =
    options.manager ??
    new RoomManager({
      store,
      now: options.now ?? (() => 1_000),
      onError: () => {},
      sweepIntervalMs: 0,
      actionTimeoutMs: options.actionTimeoutMs ?? 60_000,
      ...(options.schedule === undefined ? {} : { schedule: options.schedule }),
    });
  const p1 = new TestConnection("p1");
  await manager.handleMessage(
    p1,
    hello("create", {
      name: "Alice",
      seed: 7,
      ...(options.practice === undefined ? {} : { practice: options.practice }),
    }),
  );
  const welcome1 = p1.messages.find((message) => message.type === "welcome");
  if (welcome1?.type !== "welcome") throw new Error("missing welcome for p1");
  const code = welcome1.roomCode;
  const p2 = new TestConnection("p2");
  await manager.handleMessage(p2, hello("join", { roomCode: code, name: "Bob" }));
  const welcome2 = p2.messages.find((message) => message.type === "welcome");
  if (welcome2?.type !== "welcome") throw new Error("missing welcome for p2");
  const spectator = new TestConnection("spectator");
  await manager.handleMessage(spectator, hello("spectate", { roomCode: code }));
  await manager.handleMessage(p1, { type: "ready", v: V, ready: true });
  await manager.handleMessage(p2, { type: "ready", v: V, ready: true });
  return {
    manager,
    store,
    p1,
    p2,
    spectator,
    code,
    token1: welcome1.token!,
    token2: welcome2.token!,
    room: welcome1.room,
  };
}

class FailingHistoryStore extends MemoryOnlineStore {
  failReplace = false;
  override async replaceHistory(
    matchId: string,
    expectedSeq: number,
    progress: HistoryProgress,
  ): Promise<boolean> {
    if (this.failReplace) return false;
    return super.replaceHistory(matchId, expectedSeq, progress);
  }
}

const OPPONENT_ONLY_NAMES: Readonly<Record<Seat, readonly string[]>> = {
  p1: [
    "Daring Poro",
    "Crackshot Corsair",
    "First Mate",
    "Faithful Manufactor",
    "Noxian Drummer",
    "Vanguard Sergeant",
    "Dune Drake",
    "Petty Officer",
    "Vanguard Attendant",
    "Confront",
    "Back to Back",
    "Decisive Strike",
    "Recruit the Vanguard",
    "Garen - Rugged",
  ],
  p2: [
    "Pouty Poro",
    "Mystic Poro",
    "Traveling Merchant",
    "Sneaky Deckhand",
    "Maddened Marauder",
    "Sai Scout",
    "Tibbers",
    "Gust",
    "Incinerate",
    "Flash",
    "Morbid Return",
    "Disintegrate",
    "Firestorm",
    "Annie - Stubborn",
  ],
};

function expectNoLeak(connection: TestConnection, seat: Seat): void {
  const forbidden = OPPONENT_ONLY_NAMES[seat];
  const frames = connection.messages.map((message) => JSON.stringify(message));
  expect(frames.length).toBeGreaterThan(0);
  for (const frame of frames) {
    for (const name of forbidden) {
      expect(frame, `${seat} frame leaked hidden card ${name}`).not.toContain(name);
    }
  }
}

describe("MatchSession undo/redo", () => {
  const baseline = (id: keyof typeof SCENARIOS): MatchSession => {
    const scenario = SCENARIOS[id];
    return MatchSession.fromConfig(scenario.config, scenario.defs, undefined, {
      initialIntents: scenario.intents,
    });
  };

  it("rebobina e reaplica deterministicamente (hash/replay/log/seq monotônico)", () => {
    const session = baseline("incinerate");
    const before = {
      hash: session.stateHash(),
      view: session.snapshotFor("p1").view,
      log: session.snapshotFor("p1").log,
      seq: session.seq,
    };
    const play = session.legalFor("p1").find((intent) => intent.type === "playCard");
    expect(play).toBeDefined();
    const applied = session.apply("p1", {
      intentId: "play-1",
      expectedSeq: before.seq,
      intent: play!,
    });
    expect(applied).toMatchObject({ ok: true, seq: before.seq + 1, duplicate: false });
    const after = {
      hash: session.stateHash(),
      view: session.snapshotFor("p1").view,
      log: session.snapshotFor("p1").log,
      seq: session.seq,
    };
    expect(after.hash).not.toBe(before.hash);
    expect(session.historyView()).toMatchObject({
      canUndo: true,
      canRedo: false,
      position: 1,
      total: 1,
    });

    // Stale undo is rejected without touching state/seq.
    expect(session.undo({ intentId: "undo-stale", expectedSeq: before.seq })).toMatchObject({
      ok: false,
      code: "stale_seq",
      seq: after.seq,
    });
    expect(session.stateHash()).toBe(after.hash);
    expect(session.seq).toBe(after.seq);

    const undone = session.undo({ intentId: "undo-1", expectedSeq: after.seq });
    expect(undone).toMatchObject({ ok: true, seq: after.seq + 1, duplicate: false });
    expect(session.stateHash()).toBe(before.hash);
    expect(session.snapshotFor("p1").view).toEqual(before.view);
    expect(session.snapshotFor("p1").log).toEqual(before.log);
    // Wire seq keeps increasing while the engine state goes back.
    expect(session.seq).toBeGreaterThan(after.seq);
    expect(session.state.seq).toBe(before.view.seq);
    expect(session.historyView()).toMatchObject({
      canUndo: false,
      canRedo: true,
      position: 0,
      total: 1,
    });

    // Duplicate undo request id is idempotent and does not undo twice.
    const duplicate = session.undo({ intentId: "undo-1", expectedSeq: session.seq - 1 });
    expect(duplicate).toMatchObject({ ok: true, duplicate: true, seq: session.seq });
    expect(session.stateHash()).toBe(before.hash);

    // Nothing left to undo at the baseline.
    expect(session.undo({ intentId: "undo-empty", expectedSeq: session.seq })).toMatchObject({
      ok: false,
      code: "not_allowed",
      seq: session.seq,
    });
    expect(session.stateHash()).toBe(before.hash);

    const redone = session.redo({ intentId: "redo-1", expectedSeq: session.seq });
    expect(redone).toMatchObject({ ok: true, seq: session.seq - 1 + 1, duplicate: false });
    expect(session.stateHash()).toBe(after.hash);
    expect(session.snapshotFor("p1").view).toEqual(after.view);
    expect(session.snapshotFor("p1").log).toEqual(after.log);
    expect(session.historyView()).toMatchObject({
      canUndo: true,
      canRedo: false,
      position: 1,
      total: 1,
    });
    expect(session.redo({ intentId: "redo-empty", expectedSeq: session.seq })).toMatchObject({
      ok: false,
      code: "not_allowed",
    });

    // Replay of the canonical applied log still matches the hash.
    expect(hashState(session.state)).toBe(after.hash);
  });

  it("um intent novo depois do undo descarta o redo", () => {
    const session = baseline("incinerate");
    const first = session.legalFor("p1").find((intent) => intent.type === "playCard")!;
    expect(session.apply("p1", { intentId: "a", expectedSeq: session.seq, intent: first }).ok).toBe(
      true,
    );
    const seq1 = session.seq;
    expect(session.undo({ intentId: "u", expectedSeq: seq1 }).ok).toBe(true);
    expect(session.historyView().canRedo).toBe(true);
    const second = session.legalFor("p1").find((intent) => intent.type === "playCard")!;
    expect(
      session.apply("p1", { intentId: "b", expectedSeq: session.seq, intent: second }).ok,
    ).toBe(true);
    expect(session.historyView().canRedo).toBe(false);
    expect(session.undoneIntents()).toEqual([]);
    expect(session.redo({ intentId: "r", expectedSeq: session.seq })).toMatchObject({
      ok: false,
      code: "not_allowed",
    });
  });

  it("mantém decisão pendente coerente ao desfazer e refazer", () => {
    const session = baseline("decision-choose-objects");
    const pendingBefore = session.state.pendingDecision!;
    expect(pendingBefore).not.toBeNull();
    const decide = session.legalFor("p1").find((intent) => intent.type === "decide");
    expect(decide).toBeDefined();
    const before = session.stateHash();
    const applied = session.apply("p1", {
      intentId: "d1",
      expectedSeq: session.seq,
      intent: decide!,
    });
    expect(applied.ok).toBe(true);
    const after = session.stateHash();
    expect(after).not.toBe(before);
    expect(session.undo({ intentId: "u1", expectedSeq: session.seq }).ok).toBe(true);
    expect(session.stateHash()).toBe(before);
    expect(session.state.pendingDecision?.id).toBe(pendingBefore.id);
    expect(session.legalFor("p1").some((intent) => intent.type === "decide")).toBe(true);
    expect(session.redo({ intentId: "r1", expectedSeq: session.seq }).ok).toBe(true);
    expect(session.stateHash()).toBe(after);
  });

  it("trava o undo através da revelação dos battlefields secretos", () => {
    const setup = starterMatchSetup(7);
    const config = { ...setup.config, setup: "interactive" as const };
    const session = MatchSession.fromConfig(config, setup.defs, undefined, { rules: setup.rules });
    const pick = (seat: Seat) =>
      session.legalFor(seat).find((intent) => intent.type === "chooseBattlefield")!;
    expect(
      session.apply("p1", { intentId: "bf1", expectedSeq: session.seq, intent: pick("p1") }).ok,
    ).toBe(true);
    expect(session.historyView().canUndo).toBe(true);
    expect(session.undo({ intentId: "bf-undo-1", expectedSeq: session.seq }).ok).toBe(true);
    expect(
      session.apply("p1", { intentId: "bf1-again", expectedSeq: session.seq, intent: pick("p1") })
        .ok,
    ).toBe(true);
    expect(
      session.apply("p2", { intentId: "bf2", expectedSeq: session.seq, intent: pick("p2") }).ok,
    ).toBe(true);
    // The reveal locked the prefix: no undo across it.
    expect(session.state.turn.phase).toBe("turnOrder");
    expect(session.historyView()).toMatchObject({ canUndo: false, canRedo: false, position: 0 });
    const undoAcross = session.undo({ intentId: "bf-undo-cross", expectedSeq: session.seq });
    expect(undoAcross).toMatchObject({ ok: false, code: "not_allowed" });
    expect(session.state.turn.phase).toBe("turnOrder");
    const coin = session.state.setup!.coinWinner!;
    const order = session
      .legalFor(coin)
      .find((intent) => intent.type === "chooseTurnOrder" && intent.order === "first")!;
    expect(
      session.apply(coin, { intentId: "order", expectedSeq: session.seq, intent: order }).ok,
    ).toBe(true);
    expect(session.historyView().canUndo).toBe(true);
    expect(session.undo({ intentId: "order-undo", expectedSeq: session.seq }).ok).toBe(true);
    expect(session.state.turn.phase).toBe("turnOrder");
    expect(session.undo({ intentId: "order-undo-2", expectedSeq: session.seq })).toMatchObject({
      ok: false,
      code: "not_allowed",
    });
  });

  it("rejeita undo/redo em partida encerrada e restaura o histórico persistido com redo", () => {
    const finished = baseline("main-phase");
    const concede = finished.apply("p2", {
      intentId: "concede",
      expectedSeq: finished.seq,
      intent: { type: "concede", seat: "p2" },
    });
    expect(concede.ok).toBe(true);
    expect(finished.undo({ intentId: "finished-undo", expectedSeq: finished.seq })).toMatchObject({
      ok: false,
      code: "not_allowed",
    });

    const session = baseline("incinerate");
    const play = session.legalFor("p1").find((intent) => intent.type === "playCard")!;
    expect(session.apply("p1", { intentId: "p", expectedSeq: session.seq, intent: play }).ok).toBe(
      true,
    );
    const afterPlayHash = session.stateHash();
    const afterPlayView = session.snapshotFor("p1").view;
    const afterPlayLog = session.snapshotFor("p1").log;
    const seqAfterPlay = session.seq;
    expect(session.undo({ intentId: "u", expectedSeq: seqAfterPlay }).ok).toBe(true);
    const undoneHash = session.stateHash();
    const undoneView = session.snapshotFor("p1").view;
    const undoneLog = session.snapshotFor("p1").log;
    const seqAfterUndo = session.seq;

    const persisted = {
      id: "persisted-practice",
      config: session.config,
      intents: session.reconstructIntents(),
      undoneIntents: session.undoneIntents(),
      seq: seqAfterUndo,
      status: "playing" as const,
      finalHash: null,
    };
    const restored = MatchSession.fromPersisted(persisted, session.defs);
    expect(restored.stateHash()).toBe(undoneHash);
    expect(restored.snapshotFor("p1").view).toEqual(undoneView);
    expect(restored.snapshotFor("p1").log).toEqual(undoneLog);
    expect(restored.seq).toBe(seqAfterUndo);
    expect(restored.historyView().canRedo).toBe(true);
    expect(restored.redo({ intentId: "r", expectedSeq: restored.seq }).ok).toBe(true);
    expect(restored.stateHash()).toBe(afterPlayHash);
    expect(restored.snapshotFor("p1").view).toEqual(afterPlayView);
    expect(restored.snapshotFor("p1").log).toEqual(afterPlayLog);
    expect(restored.seq).toBe(seqAfterUndo + 1);
  });
});

describe("RoomManager practice room undo/redo", () => {
  it("persiste a flag practice e expõe no RoomView; sala normal rejeita not_allowed", async () => {
    const practice = await createPracticeRoom({ practice: true });
    expect(practice.room.practice).toBe(true);
    const record = await practice.store.findRoomByCode(practice.code);
    expect(record?.practice).toBe(true);

    const normal = await createPracticeRoom();
    expect(normal.room.practice).toBe(false);
    expect((await normal.store.findRoomByCode(normal.code))?.practice).toBe(false);
    await driveToP1Main(normal.manager, normal.p1, normal.p2);
    const before = latest(normal.p1)!;
    await normal.manager.handleMessage(normal.p1, {
      type: "undo",
      v: V,
      intentId: "normal-undo",
      expectedSeq: before.seq,
    });
    expect(normal.p1.messages.at(-1)).toMatchObject({
      type: "rejected",
      intentId: "normal-undo",
      code: "not_allowed",
    });
    expect(latest(normal.p1)).toEqual(before);
    expect(normal.p1.messages.some((message) => message.type === "stateSync")).toBe(false);
  });

  it("aceita undo/redo de qualquer assento, transmite aos dois + espectador com seq monotônico e reidrata", async () => {
    const fixture = await createPracticeRoom({ practice: true });
    await driveToP1Main(fixture.manager, fixture.p1, fixture.p2);
    const before = latest(fixture.p1)!;
    const beforeP2 = latest(fixture.p2)!;
    const beforeSpectator = latest(fixture.spectator)!;
    expect(before.practice).toBe(true);
    expect(beforeSpectator.view.players).toBeDefined();
    expect(before.history.canUndo).toBe(true);

    const action = before.legal.find((intent) => intent.type === "activateRune")!;
    expect(action).toBeDefined();
    await sendIntent(fixture.manager, fixture.p1, before, action, "practice-action-1");
    const afterAction = latest(fixture.p1)!;
    const afterActionP2 = latest(fixture.p2)!;
    const afterActionSpectator = latest(fixture.spectator)!;
    expect(afterAction.view).not.toEqual(before.view);
    expect(afterActionP2.view).not.toEqual(beforeP2.view);
    expect(afterActionSpectator.view).not.toEqual(beforeSpectator.view);
    expect(afterAction.seq).toBe(before.seq + 1);
    expect(afterActionP2.seq).toBe(afterAction.seq);
    expect(afterActionSpectator.seq).toBe(afterAction.seq);

    // B undoes A's action.
    await fixture.manager.handleMessage(fixture.p2, {
      type: "undo",
      v: V,
      intentId: "practice-undo-1",
      expectedSeq: afterAction.seq,
    });
    const undoneP1 = latest(fixture.p1)!;
    const undoneP2 = latest(fixture.p2)!;
    const undoneSpectator = latest(fixture.spectator)!;
    expect(undoneP1.seq).toBe(afterAction.seq + 1);
    expect(undoneP1.view).toEqual(before.view);
    expect(undoneP1.log).toEqual(before.log);
    expect(undoneP1.history).toEqual({
      ...before.history,
      canRedo: true,
      total: before.history.total + 1,
    });
    expect(undoneP2.view).toEqual(beforeP2.view);
    expect(undoneP2.log).toEqual(beforeP2.log);
    expect(undoneP2.seq).toBe(undoneP1.seq);
    expect(undoneP1.snapshotSeq).toBe(undoneP1.seq);
    expect(undoneP2.snapshotSeq).toBe(undoneP1.seq);
    expect(undoneSpectator.snapshotSeq).toBe(undoneP1.seq);
    expect(undoneSpectator.view).toEqual(beforeSpectator.view);
    // Engine state went back; wire seq did not reuse any previous value.
    expect(undoneP1.view.seq).toBe(before.view.seq);
    expect(undoneP1.seq).toBeGreaterThan(undoneP1.view.seq);

    const matchId = undoneP1.matchId;
    const storedAfterUndo = (await fixture.store.getMatch(matchId))!;
    expect(storedAfterUndo.seq).toBe(undoneP1.seq);
    expect(storedAfterUndo.undoneIntents).toHaveLength(1);
    expect(storedAfterUndo.intents).toHaveLength(undoneP1.view.seq);

    // Restart: a fresh manager rehydrates the current (undone) state and the redo stack.
    const restarted = new RoomManager({
      store: fixture.store,
      now: () => 1_000,
      onError: () => {},
      sweepIntervalMs: 0,
      actionTimeoutMs: 60_000,
    });
    const resumed = new TestConnection("resumed", "test-p1");
    await restarted.handleMessage(
      resumed,
      hello("resume", { roomCode: fixture.code, token: fixture.token1 }),
    );
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    if (welcome?.type !== "welcome") throw new Error("missing resumed welcome");
    expect(welcome.snapshot?.practice).toBe(true);
    expect(welcome.snapshot?.seq).toBe(undoneP1.seq);
    expect(welcome.snapshot?.view).toEqual(before.view);
    expect(welcome.snapshot?.log).toEqual(before.log);
    expect(welcome.snapshot?.history).toEqual(undoneP1.history);

    await restarted.handleMessage(resumed, {
      type: "redo",
      v: V,
      intentId: "practice-redo-1",
      expectedSeq: undoneP1.seq,
    });
    const redone = latest(resumed)!;
    expect(redone.seq).toBe(undoneP1.seq + 1);
    expect(redone.view).toEqual(afterAction.view);
    expect(redone.log).toEqual(afterAction.log);
    expect(redone.history).toEqual({
      ...afterAction.history,
      canRedo: false,
      total: afterAction.history.total,
    });
    const storedAfterRedo = (await fixture.store.getMatch(matchId))!;
    expect(storedAfterRedo.seq).toBe(redone.seq);
    expect(storedAfterRedo.undoneIntents).toEqual([]);

    // Rehydrating after redo restores the latest state too.
    const restartedAgain = new RoomManager({
      store: fixture.store,
      now: () => 1_000,
      onError: () => {},
      sweepIntervalMs: 0,
      actionTimeoutMs: 60_000,
    });
    const resumedP2 = new TestConnection("resumed-p2", "test-p2");
    await restartedAgain.handleMessage(
      resumedP2,
      hello("resume", { roomCode: fixture.code, token: fixture.token2 }),
    );
    const welcomeP2 = resumedP2.messages.find((message) => message.type === "welcome");
    expect(welcomeP2?.type === "welcome" ? welcomeP2.snapshot?.view : null).toEqual(
      afterActionP2.view,
    );
    expect(welcomeP2?.type === "welcome" ? welcomeP2.snapshot?.seq : null).toBe(redone.seq);

    expectNoLeak(fixture.p1, "p1");
    expectNoLeak(fixture.p2, "p2");
  });

  it("rejeita undo/redo em lobby e depois do fim da partida sem mudar o estado", async () => {
    const lobbyStore = new MemoryOnlineStore({ now: () => 1_000 });
    const lobbyManager = new RoomManager({
      store: lobbyStore,
      now: () => 1_000,
      onError: () => {},
      sweepIntervalMs: 0,
    });
    const host = new TestConnection("host");
    await lobbyManager.handleMessage(
      host,
      hello("create", { name: "Ana", seed: 7, practice: true }),
    );
    await lobbyManager.handleMessage(host, {
      type: "undo",
      v: V,
      intentId: "lobby-undo",
      expectedSeq: 0,
    });
    expect(host.messages.at(-1)).toMatchObject({
      type: "rejected",
      intentId: "lobby-undo",
      code: "not_allowed",
    });

    const fixture = await createPracticeRoom({ practice: true });
    await driveToP1Main(fixture.manager, fixture.p1, fixture.p2);
    const before = latest(fixture.p1)!;
    await sendIntent(
      fixture.manager,
      fixture.p2,
      latest(fixture.p2)!,
      { type: "concede", seat: "p2" },
      "concede-practice",
    );
    expect(latest(fixture.p1)!.view.status.kind).toBe("finished");
    const finished = latest(fixture.p1)!;
    await fixture.manager.handleMessage(fixture.p1, {
      type: "undo",
      v: V,
      intentId: "finished-undo",
      expectedSeq: finished.seq,
    });
    expect(fixture.p1.messages.at(-1)).toMatchObject({
      type: "rejected",
      intentId: "finished-undo",
      code: "not_allowed",
    });
    expect(latest(fixture.p1)).toEqual(finished);
    expect(fixture.p1.messages.at(-1)).not.toMatchObject({ type: "stateSync" });
    expect(before.view.status.kind).toBe("playing");
  });

  it("faz rollback se a persistência do undo falhar", async () => {
    const store = new FailingHistoryStore({ now: () => 1_000 });
    const fixture = await createPracticeRoom({ practice: true, store });
    await driveToP1Main(fixture.manager, fixture.p1, fixture.p2);
    const before = latest(fixture.p1)!;
    const action = before.legal.find((intent) => intent.type === "activateRune")!;
    await sendIntent(fixture.manager, fixture.p1, before, action, "persist-action");
    const afterAction = latest(fixture.p1)!;
    const afterActionP2 = latest(fixture.p2)!;
    store.failReplace = true;
    await fixture.manager.handleMessage(fixture.p1, {
      type: "undo",
      v: V,
      intentId: "persist-undo-fail",
      expectedSeq: afterAction.seq,
    });
    expect(fixture.p1.messages.at(-1)).toMatchObject({
      type: "rejected",
      intentId: "persist-undo-fail",
      code: "storage_error",
      seq: afterAction.seq,
    });
    expect(latest(fixture.p1)).toEqual(afterAction);
    expect(latest(fixture.p2)).toEqual(afterActionP2);
    store.failReplace = false;
    await fixture.manager.handleMessage(fixture.p1, {
      type: "undo",
      v: V,
      intentId: "persist-undo-ok",
      expectedSeq: afterAction.seq,
    });
    expect(latest(fixture.p1)!.view).toEqual(before.view);
    expect(latest(fixture.p1)!.seq).toBe(afterAction.seq + 1);
  });

  it("rearma os timers de ação coerentes com o novo seq após undo", async () => {
    let now = 1_000;
    const active = new Map<number, boolean>();
    let nextTimer = 1;
    const schedule = (callback: () => void, ms: number) => {
      void callback;
      void ms;
      const id = nextTimer++;
      active.set(id, true);
      return { cancel: () => active.delete(id) };
    };
    const fixture = await createPracticeRoom({
      practice: true,
      now: () => now,
      schedule,
      actionTimeoutMs: 60_000,
    });
    await driveToP1Main(fixture.manager, fixture.p1, fixture.p2);
    const before = latest(fixture.p1)!;
    const action = before.legal.find((intent) => intent.type === "activateRune")!;
    await sendIntent(fixture.manager, fixture.p1, before, action, "timer-action");
    const afterAction = latest(fixture.p1)!;
    const deadlineBeforeUndo = afterAction.clocks.actionDeadlineAt.p1;
    expect(deadlineBeforeUndo).toBeDefined();
    now += 5_000;
    await fixture.manager.handleMessage(fixture.p1, {
      type: "undo",
      v: V,
      intentId: "timer-undo",
      expectedSeq: afterAction.seq,
    });
    const undone = latest(fixture.p1)!;
    expect(undone.clocks.actionDeadlineAt.p1).toBe(now + 60_000);
    expect(undone.clocks.actionDeadlineAt.p1).not.toBe(deadlineBeforeUndo);
    expect(undone.seq).toBe(afterAction.seq + 1);
    // No stale duplicate timers accumulate: at most one per connected seat.
    expect(active.size).toBeLessThanOrEqual(2);
  });
});
