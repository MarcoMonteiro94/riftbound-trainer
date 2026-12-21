import { describe, expect, it } from "vitest";
import { WebSocket as WsClient } from "ws";
import {
  HIDDEN_DEF_ID,
  isHandle,
  projectSpectatorState,
  type CardInstanceId,
  type GameState,
  type IntentInput,
} from "@/lib/sim/engine";
import {
  MemoryOnlineStore,
  parseServerMessage,
  type ClientMessage,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import { startOnlineServer, type RunningOnlineServer } from "@/server/online/server";
import {
  MAX_SPECTATORS_PER_ROOM,
  SPECTATOR_READ_ONLY_MESSAGE,
  SPECTATOR_ROOM_FULL_MESSAGE,
} from "@/server/online/spectator-hub";

const V = 1 as const;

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

interface FakeTask {
  readonly id: number;
  readonly at: number;
  readonly callback: () => void;
  canceled: boolean;
}

class FakeTimers {
  now = 1_000;
  private nextId = 1;
  readonly tasks: FakeTask[] = [];

  readonly schedule = (callback: () => void, ms: number) => {
    const task: FakeTask = { id: this.nextId++, at: this.now + ms, callback, canceled: false };
    this.tasks.push(task);
    return {
      cancel: () => {
        task.canceled = true;
      },
    };
  };

  active(): FakeTask[] {
    return this.tasks.filter((task) => !task.canceled);
  }

  async advance(ms: number, drain: () => Promise<void>): Promise<void> {
    const target = this.now + ms;
    for (;;) {
      const next = this.tasks
        .filter((task) => !task.canceled && task.at <= target)
        .sort((left, right) => left.at - right.at || left.id - right.id)[0];
      if (next === undefined) break;
      next.canceled = true;
      this.now = next.at;
      next.callback();
      await drain();
    }
    this.now = target;
  }
}

type HelloAction = "create" | "join" | "resume" | "spectate";

function hello(
  action: HelloAction,
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, ...extra };
}

interface RoomFixture {
  readonly manager: RoomManager;
  readonly timers: FakeTimers;
  readonly p1: TestConnection;
  readonly p2: TestConnection;
  readonly code: string;
  readonly token1: string;
  readonly token2: string;
}

async function createFixture(
  options: {
    readonly seed?: number;
    readonly actionTimeoutMs?: number;
    readonly disconnectGraceMs?: number;
  } = {},
): Promise<RoomFixture> {
  const timers = new FakeTimers();
  const store = new MemoryOnlineStore({ now: () => timers.now });
  const manager = new RoomManager({
    store,
    now: () => timers.now,
    schedule: timers.schedule,
    onError: () => {},
    sweepIntervalMs: 0,
    ...(options.actionTimeoutMs === undefined ? {} : { actionTimeoutMs: options.actionTimeoutMs }),
    ...(options.disconnectGraceMs === undefined
      ? {}
      : { disconnectGraceMs: options.disconnectGraceMs }),
  });
  const p1 = new TestConnection("p1");
  await manager.handleMessage(p1, hello("create", { name: "Alice", seed: options.seed ?? 7 }));
  const welcome1 = p1.messages.find((message) => message.type === "welcome");
  if (welcome1?.type !== "welcome") throw new Error("missing welcome for p1");
  const code = welcome1.roomCode;
  const token1 = welcome1.token!;
  const p2 = new TestConnection("p2");
  await manager.handleMessage(p2, hello("join", { roomCode: code, name: "Bob" }));
  const welcome2 = p2.messages.find((message) => message.type === "welcome");
  if (welcome2?.type !== "welcome") throw new Error("missing welcome for p2");
  return { manager, timers, p1, p2, code, token1, token2: welcome2.token! };
}

async function startMatch(fixture: RoomFixture): Promise<void> {
  await fixture.manager.handleMessage(fixture.p1, { type: "ready", v: V, ready: true });
  await fixture.manager.handleMessage(fixture.p2, { type: "ready", v: V, ready: true });
}

async function attachSpectator(
  fixture: RoomFixture,
  connection: TestConnection,
): Promise<Extract<ServerMessage, { type: "welcome" }>> {
  await fixture.manager.handleMessage(connection, hello("spectate", { roomCode: fixture.code }));
  const welcome = connection.messages.find((message) => message.type === "welcome");
  if (welcome?.type !== "welcome") {
    throw new Error(
      `missing spectator welcome: ${JSON.stringify(connection.messages.at(-1) ?? null)}`,
    );
  }
  return welcome;
}

interface LatestWire {
  readonly matchId: string;
  readonly seq: number;
  readonly view: GameState;
  readonly legal: readonly IntentInput[];
}

function fromSnapshot(snapshot: MatchSnapshot): LatestWire {
  return {
    matchId: snapshot.matchId,
    seq: snapshot.seq,
    view: snapshot.view,
    legal: snapshot.legal,
  };
}

function latest(connection: TestConnection): LatestWire | null {
  let current: LatestWire | null = null;
  for (const message of connection.messages) {
    if (message.type === "welcome" && message.snapshot !== undefined) {
      current = fromSnapshot(message.snapshot);
    } else if (message.type === "matchStart") {
      current = fromSnapshot(message.snapshot);
    } else if (message.type === "state") {
      current = {
        matchId: message.matchId,
        seq: message.seq,
        view: message.view,
        legal: message.legal,
      };
    }
  }
  return current;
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
  fixture: RoomFixture,
  spectator?: TestConnection,
): Promise<LatestWire> {
  let counter = 0;
  let seenSpectatorMessages = spectator?.messages.length ?? 0;
  for (let step = 0; step < 60; step += 1) {
    const p1State = latest(fixture.p1);
    if (p1State !== null && isP1Main(p1State)) return p1State;
    const p2State = latest(fixture.p2);
    for (const [connection, state] of [
      [fixture.p1, p1State],
      [fixture.p2, p2State],
    ] as const) {
      if (state === null) continue;
      const pick = pickSetupIntent(state.legal);
      if (pick === null) continue;
      await sendIntent(fixture.manager, connection, state, pick, `drive-${counter++}`);
      if (spectator !== undefined) {
        const room = activeRoom(fixture);
        assertSpectatorMessages(spectator, seenSpectatorMessages, room.session!.state);
        seenSpectatorMessages = spectator.messages.length;
      }
      break;
    }
  }
  throw new Error("Setup did not reach the p1 main phase");
}

function activeRoom(fixture: RoomFixture) {
  const room = fixture.manager.runtime.roomsByCode.get(fixture.code);
  if (room === undefined) throw new Error("active room missing");
  return room;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface SpectatorHidden {
  readonly hiddenCards: ReadonlySet<string>;
  readonly hiddenDefs: ReadonlySet<string>;
  readonly visibleDefs: ReadonlySet<string>;
  readonly view: GameState;
}

function spectatorHidden(state: GameState): SpectatorHidden {
  const view = projectSpectatorState(state);
  const visibleIds = new Set<string>();
  for (const id of Object.keys(view.cards)) {
    if (!isHandle(id)) visibleIds.add(id);
  }
  const hiddenCards = new Set<string>();
  const visibleDefs = new Set<string>();
  const hiddenDefs = new Set<string>();
  for (const [id, card] of Object.entries(state.cards)) {
    if (visibleIds.has(id)) visibleDefs.add(card.defId);
    else {
      hiddenCards.add(id);
      hiddenDefs.add(card.defId);
    }
  }
  for (const defId of visibleDefs) hiddenDefs.delete(defId);
  hiddenDefs.delete(HIDDEN_DEF_ID);
  return { hiddenCards, hiddenDefs, visibleDefs, view };
}

function expectModeRedacted(view: GameState, hidden: SpectatorHidden, messageJson: string): void {
  expect(view.rng).toEqual({ state: 0 });
  expect(view.nextInstance).toBe(0);
  expect("hiddenFinalizedCards" in view).toBe(false);
  expect(messageJson).not.toContain("seenBy");
  for (const seat of ["p1", "p2"] as const) {
    expect(view.players[seat].collection).toBeUndefined();
  }
  if (view.setup !== undefined) {
    expect(view.setup.options).toEqual({ p1: [], p2: [] });
    expect(view.setup.picks).toEqual({ p1: null, p2: null });
  }
  if (view.pendingDecision !== null) {
    expect(view.pendingDecision.options.every((option) => option === null)).toBe(true);
    expect(view.pendingDecision.params).not.toHaveProperty("source");
    expect(view.pendingDecision.params).not.toHaveProperty("totalMight");
  }
  const scanned = messageJson.replace(/"matchId":"[^"]*"/g, '"matchId":""');
  const tokens = scanned.match(/(?<![A-Za-z0-9])c\d+(?!\d)/g) ?? [];
  expect(tokens.filter((token) => hidden.hiddenCards.has(token))).toEqual([]);
  if (hidden.hiddenDefs.size > 0) {
    const pattern = new RegExp(
      `(?<![A-Za-z0-9_-])(?:${[...hidden.hiddenDefs].map(escapeRegExp).join("|")})(?![A-Za-z0-9_-])`,
    );
    expect(scanned.match(pattern), "spectator frame leaked hidden defIds").toBeNull();
  }
}

function expectSpectatorLogRedacted(log: readonly MatchSnapshot["log"][number][]): void {
  for (const entry of log) {
    expect(Object.keys(entry.intent).sort()).toEqual(["seat", "type"]);
    expect(entry.seen).toEqual({});
  }
}

function expectSpectatorMessageRedacted(message: ServerMessage, state: GameState): void {
  const hidden = spectatorHidden(state);
  const json = JSON.stringify(message);
  expectModeRedacted(hidden.view, hidden, json);
  if (message.type === "welcome" && message.snapshot !== undefined) {
    const snapshot = message.snapshot;
    expect(snapshot.legal).toEqual([]);
    expectSpectatorLogRedacted(snapshot.log);
    for (const defId of Object.keys(snapshot.defs)) {
      expect(hidden.visibleDefs.has(defId), `spectator defs leaked ${defId}`).toBe(true);
    }
  } else if (message.type === "matchStart") {
    const snapshot = message.snapshot;
    expect(snapshot.legal).toEqual([]);
    expectSpectatorLogRedacted(snapshot.log);
    for (const defId of Object.keys(snapshot.defs)) {
      expect(hidden.visibleDefs.has(defId), `spectator defs leaked ${defId}`).toBe(true);
    }
  } else if (message.type === "state") {
    expect(message.legal).toEqual([]);
    expectSpectatorLogRedacted([message.entry]);
    for (const defId of Object.keys(message.defsAdded)) {
      expect(hidden.visibleDefs.has(defId), `spectator defsAdded leaked ${defId}`).toBe(true);
    }
  }
}

function assertSpectatorMessages(connection: TestConnection, from: number, state: GameState): void {
  const messages = connection.messages.slice(from);
  for (const message of messages) {
    expectSpectatorMessageRedacted(message, state);
  }
}

describe("spectator hub and handler (I9b)", () => {
  it("serves open-hand spectator frames through a real starter match and card play", async () => {
    const fixture = await createFixture({
      seed: 7,
      actionTimeoutMs: 60_000,
      disconnectGraceMs: 90_000,
    });
    const spectator = new TestConnection("spectator");
    const welcome = await attachSpectator(fixture, spectator);
    expect(welcome.role).toBe("spectator");
    expect(welcome.seat).toBeUndefined();
    expect(welcome.token).toBeUndefined();
    expect(welcome.snapshot).toBeUndefined();
    expect(welcome.room.spectatorCount).toBe(1);
    expect(welcome.room.canSpectate).toBe(true);
    expect(welcome.room.status).toBe("lobby");

    const room = activeRoom(fixture);
    expect(room.conns.p1).toBe(fixture.p1);
    expect(room.conns.p2).toBe(fixture.p2);
    expect(fixture.manager.runtime.presenceFor(room).spectators).toBe(1);
    const p1Room = [...fixture.p1.messages].reverse().find((message) => message.type === "room");
    expect(p1Room?.type === "room" ? p1Room.room.spectatorCount : -1).toBe(1);
    const p1Presence = [...fixture.p1.messages]
      .reverse()
      .find((message) => message.type === "presence");
    expect(p1Presence?.type === "presence" ? p1Presence.presence.spectators : -1).toBe(1);

    await startMatch(fixture);
    const start = spectator.messages.find((message) => message.type === "matchStart");
    expect(start?.type).toBe("matchStart");
    if (start?.type !== "matchStart") return;
    expect(start.snapshot.seq).toBe(0);
    expect(start.snapshot.view).toEqual(projectSpectatorState(room.session!.state));
    expect(start.snapshot.legal).toEqual([]);
    expect(start.snapshot.log).toEqual([]);
    expectSpectatorMessageRedacted(start, room.session!.state);
    // #929: both decks are open to the spectator from the start, with their defs.
    for (const seat of ["p1", "p2"] as const) {
      for (const zone of ["mainDeck", "runeDeck"] as const) {
        const ids = start.snapshot.view.players[seat][zone];
        expect(ids.length, `${seat}.${zone}`).toBeGreaterThan(0);
        for (const id of ids) {
          expect(id).toMatch(/^c\d+$/);
          const defId = start.snapshot.view.cards[id as CardInstanceId]!.defId;
          expect(defId).not.toBe("__hidden__");
          expect(start.snapshot.defs).toHaveProperty(defId);
        }
      }
    }

    let seenSpectatorMessages = 0;
    await driveToP1Main(fixture, spectator);
    seenSpectatorMessages = spectator.messages.length;
    const inMain = latest(spectator)!;
    for (const seat of ["p1", "p2"] as const) {
      const hand = inMain.view.players[seat].hand;
      expect(hand.length, `${seat}.hand`).toBeGreaterThan(0);
      for (const id of hand) {
        expect(id).toMatch(/^c\d+$/);
        expect(inMain.view.cards[id as CardInstanceId]!.defId).not.toBe("__hidden__");
      }
    }
    const p1State = latest(fixture.p1)!;
    const play = p1State.legal.find((intent) => intent.type === "playCard");
    expect(play).toBeDefined();
    if (play === undefined) return;
    const playedDef = room.session!.state.cards[play.cardId as CardInstanceId]!.defId;
    // The played hand card was already visible (open hand) in the initial defs.
    expect(start.snapshot.defs).toHaveProperty(playedDef);
    await sendIntent(fixture.manager, fixture.p1, p1State, play, "play-card-1");
    assertSpectatorMessages(spectator, seenSpectatorMessages, room.session!.state);
    const afterPlay = latest(spectator)!;
    expect(afterPlay.seq).toBe(p1State.seq + 1);
    expect(afterPlay.legal).toEqual([]);
    const stateMessages = spectator.messages.filter((message) => message.type === "state");
    expect(stateMessages.length).toBeGreaterThan(0);
  });

  it("rejects deck, ready, rematch, leave, queue and intent from a spectator without side effects", async () => {
    const fixture = await createFixture({ seed: 7 });
    const spectator = new TestConnection("spectator");
    await attachSpectator(fixture, spectator);
    const room = activeRoom(fixture);

    const lobbySnapshot = () => ({
      hash: room.session === null ? null : room.session.stateHash(),
      seq: room.session?.state.seq ?? null,
      ready: JSON.stringify(room.ready),
      decks: JSON.stringify(room.resolvedDecks),
      rematch: JSON.stringify(room.rematch),
      status: room.status,
    });
    const beforeLobby = lobbySnapshot();
    const blockedInLobby: ClientMessage[] = [
      { type: "deck", v: V, deck: { kind: "starter", id: "garen" } },
      { type: "ready", v: V, ready: true },
      { type: "rematch", v: V },
      { type: "leave", v: V },
      { type: "queue", v: V, action: "join" },
      { type: "queue", v: V, action: "cancel" },
    ];
    const p1MessagesBefore = fixture.p1.messages.length;
    const spectatorMessagesBefore = spectator.messages.length;
    for (const message of blockedInLobby) {
      await fixture.manager.handleMessage(spectator, message);
      expect(spectator.messages.at(-1)).toMatchObject({
        type: "error",
        code: "not_allowed",
        message: SPECTATOR_READ_ONLY_MESSAGE,
      });
    }
    expect(spectator.messages.length).toBe(spectatorMessagesBefore + blockedInLobby.length);
    expect(fixture.p1.messages.length).toBe(p1MessagesBefore);
    expect(lobbySnapshot()).toEqual(beforeLobby);
    expect(room.ready).toEqual({});
    expect(fixture.manager.runtime.presenceFor(room).spectators).toBe(1);
    expect(fixture.manager.runtime.roomView(room).spectatorCount).toBe(1);

    await startMatch(fixture);
    const session = room.session!;
    const playingBefore = {
      hash: session.stateHash(),
      seq: session.state.seq,
      state: session.state,
      rematch: JSON.stringify(room.rematch),
      presence: JSON.stringify(fixture.manager.runtime.presenceFor(room)),
      spectatorCount: fixture.manager.runtime.roomView(room).spectatorCount,
      playerMessages: fixture.p1.messages.length,
    };
    const spectatorSeqBefore = spectator.messages.length;
    const blockedInMatch: ClientMessage[] = [
      {
        type: "intent",
        v: V,
        intentId: "spectator-intent",
        expectedSeq: session.state.seq,
        intent: { type: "concede", seat: "p1" },
      },
      { type: "deck", v: V, deck: { kind: "starter", id: "garen" } },
      { type: "ready", v: V, ready: true },
      { type: "rematch", v: V },
      { type: "leave", v: V },
      { type: "queue", v: V, action: "join" },
    ];
    for (const message of blockedInMatch) {
      await fixture.manager.handleMessage(spectator, message);
      expect(spectator.messages.at(-1)).toMatchObject({
        type: "error",
        code: "not_allowed",
        message: SPECTATOR_READ_ONLY_MESSAGE,
      });
    }
    expect(spectator.messages.length).toBe(spectatorSeqBefore + blockedInMatch.length);
    expect(room.session).toBe(session);
    expect(room.session!.state).toBe(playingBefore.state);
    expect(room.session!.stateHash()).toBe(playingBefore.hash);
    expect(room.session!.state.seq).toBe(playingBefore.seq);
    expect(JSON.stringify(room.rematch)).toBe(playingBefore.rematch);
    expect(JSON.stringify(fixture.manager.runtime.presenceFor(room))).toBe(playingBefore.presence);
    expect(fixture.manager.runtime.roomView(room).spectatorCount).toBe(
      playingBefore.spectatorCount,
    );
    expect(fixture.p1.messages.length).toBe(playingBefore.playerMessages);
    expect(room.status).toBe("playing");
    expect(room.conns.p1).toBe(fixture.p1);
    expect(room.conns.p2).toBe(fixture.p2);

    // The blocked leave did not detach the spectator: a real action still reaches it.
    const p1State = latest(fixture.p1)!;
    const pick = p1State.legal.find((intent) => intent.type === "chooseBattlefield")!;
    await sendIntent(fixture.manager, fixture.p1, p1State, pick, "after-blocked");
    expect(latest(spectator)?.seq).toBe(playingBefore.seq + 1);
  });

  it("enforces the per-room spectator socket limit and frees slots on disconnect", async () => {
    const fixture = await createFixture({ seed: 7 });
    const spectators: TestConnection[] = [];
    for (let index = 0; index < MAX_SPECTATORS_PER_ROOM; index += 1) {
      const spectator = new TestConnection(`spec-${index}`);
      await attachSpectator(fixture, spectator);
      spectators.push(spectator);
    }
    const room = activeRoom(fixture);
    expect(fixture.manager.runtime.roomView(room).spectatorCount).toBe(MAX_SPECTATORS_PER_ROOM);
    expect(fixture.manager.runtime.presenceFor(room).spectators).toBe(MAX_SPECTATORS_PER_ROOM);

    const extra = new TestConnection("spec-extra");
    await fixture.manager.handleMessage(extra, hello("spectate", { roomCode: fixture.code }));
    expect(extra.messages.at(-1)).toMatchObject({
      type: "error",
      code: "room_full",
      message: SPECTATOR_ROOM_FULL_MESSAGE,
    });
    expect(extra.messages.some((message) => message.type === "welcome")).toBe(false);
    expect(fixture.manager.runtime.roomView(room).spectatorCount).toBe(MAX_SPECTATORS_PER_ROOM);

    const leaving = spectators[0]!;
    await fixture.manager.handleDisconnect(leaving);
    await fixture.manager.drain();
    expect(fixture.manager.runtime.roomView(room).spectatorCount).toBe(MAX_SPECTATORS_PER_ROOM - 1);
    const replacement = new TestConnection("spec-replacement");
    await attachSpectator(fixture, replacement);
    expect(fixture.manager.runtime.roomView(room).spectatorCount).toBe(MAX_SPECTATORS_PER_ROOM);
    expect(replacement.messages.some((message) => message.type === "welcome")).toBe(true);
  });

  it("does not change player snapshots, timeouts, grace or rematch votes", async () => {
    const fixture = await createFixture({
      seed: 7,
      actionTimeoutMs: 10_000,
      disconnectGraceMs: 5_000,
    });
    await startMatch(fixture);
    const room = activeRoom(fixture);
    const session = room.session!;
    const p1SnapshotBefore = fixture.manager.runtime.snapshotFor(room, "p1");
    const clocksBefore = fixture.manager.runtime.clocks(room);
    const timersBefore = fixture.timers.active().length;
    const legalBefore = JSON.stringify(session.legalFor("p1"));

    const spectator = new TestConnection("spectator");
    await attachSpectator(fixture, spectator);
    const p1SnapshotAfter = fixture.manager.runtime.snapshotFor(room, "p1");
    expect(JSON.stringify(session.legalFor("p1"))).toBe(legalBefore);
    expect(p1SnapshotAfter.view).toEqual(p1SnapshotBefore.view);
    expect(p1SnapshotAfter.legal).toEqual(p1SnapshotBefore.legal);
    expect(p1SnapshotAfter.log).toEqual(p1SnapshotBefore.log);
    expect(p1SnapshotAfter.defs).toEqual(p1SnapshotBefore.defs);
    expect(p1SnapshotAfter.clocks).toEqual(p1SnapshotBefore.clocks);
    expect(p1SnapshotAfter.presence.spectators).toBe(1);
    expect(p1SnapshotBefore.presence.spectators).toBe(0);
    expect(fixture.manager.runtime.clocks(room)).toEqual(clocksBefore);
    expect(fixture.timers.active()).toHaveLength(timersBefore);

    // The seat whose turn it is still times out normally; the spectator gets the state.
    const seqBefore = session.state.seq;
    await fixture.timers.advance(10_000, () => fixture.manager.drain());
    expect(session.state.seq).toBe(seqBefore + 1);
    expect(latest(spectator)?.seq).toBe(seqBefore + 1);
    expect(room.status).toBe("playing");

    // Spectators cannot vote rematch; votes stay unchanged.
    await fixture.manager.handleMessage(spectator, { type: "rematch", v: V });
    expect(room.rematch).toEqual({ status: "idle", votes: [] });
    expect(fixture.manager.runtime.snapshotFor(room, "p1").rematch).toEqual({
      status: "idle",
      votes: [],
    });

    // A spectator disconnect neither starts grace nor concedes for a seat.
    const graceClocks = fixture.manager.runtime.clocks(room).disconnectDeadlineAt;
    const timersWithSpectator = fixture.timers.active().length;
    await fixture.manager.handleDisconnect(spectator);
    await fixture.manager.drain();
    expect(fixture.manager.runtime.clocks(room).disconnectDeadlineAt).toEqual(graceClocks);
    expect(fixture.timers.active()).toHaveLength(timersWithSpectator);
    expect(room.status).toBe("playing");
    expect(room.conns.p1).toBe(fixture.p1);
    expect(room.conns.p2).toBe(fixture.p2);
  });

  it("gives a reconnecting spectator the current snapshot and sends matchStart on rematch", async () => {
    const fixture = await createFixture({ seed: 7 });
    await startMatch(fixture);
    const room = activeRoom(fixture);
    const first = new TestConnection("spectator-1");
    const firstWelcome = await attachSpectator(fixture, first);
    expect(firstWelcome.snapshot?.seq).toBe(0);

    const p1State = latest(fixture.p1)!;
    const pick = p1State.legal.find((intent) => intent.type === "chooseBattlefield")!;
    await sendIntent(fixture.manager, fixture.p1, p1State, pick, "pick-1");
    expect(latest(first)?.seq).toBe(1);

    await fixture.manager.handleDisconnect(first);
    await fixture.manager.drain();
    expect(fixture.manager.runtime.roomView(room).spectatorCount).toBe(0);

    const reconnected = new TestConnection("spectator-2");
    const welcome = await attachSpectator(fixture, reconnected);
    expect(welcome.snapshot).toBeDefined();
    const session = room.session!;
    expect(welcome.snapshot?.seq).toBe(session.state.seq);
    expect(welcome.snapshot?.seq).toBe(1);
    expect(welcome.snapshot?.view).toEqual(projectSpectatorState(session.state));
    expect(welcome.snapshot?.legal).toEqual([]);
    expect(welcome.snapshot?.log).toHaveLength(1);
    expectSpectatorLogRedacted(welcome.snapshot?.log ?? []);
    expectSpectatorMessageRedacted(welcome, session.state);
    expect(fixture.manager.runtime.roomView(room).spectatorCount).toBe(1);

    // Finish the match, then the two seats vote rematch: spectators see the
    // votes, the room update and the new matchStart.
    const p2State = latest(fixture.p2)!;
    await sendIntent(
      fixture.manager,
      fixture.p2,
      p2State,
      { type: "concede", seat: "p2" },
      "concede-1",
    );
    expect(latest(reconnected)?.view.status.kind).toBe("finished");
    const rematchBefore = reconnected.messages.length;
    await fixture.manager.handleMessage(fixture.p1, { type: "rematch", v: V });
    const waiting = reconnected.messages
      .slice(rematchBefore)
      .find((message) => message.type === "rematch");
    expect(waiting?.type === "rematch" ? waiting.rematch : null).toEqual({
      status: "waiting",
      votes: ["p1"],
    });
    const oldMatchId = session.matchId;
    const beforeStart = reconnected.messages.length;
    await fixture.manager.handleMessage(fixture.p2, { type: "rematch", v: V });
    const newSession = room.session!;
    expect(newSession.matchId).not.toBe(oldMatchId);
    const start = reconnected.messages
      .slice(beforeStart)
      .find((message) => message.type === "matchStart");
    expect(start?.type).toBe("matchStart");
    if (start?.type !== "matchStart") return;
    expect(start.snapshot.matchId).toBe(newSession.matchId);
    expect(start.snapshot.seq).toBe(0);
    expect(start.snapshot.view).toEqual(projectSpectatorState(newSession.state));
    expect(start.snapshot.legal).toEqual([]);
    expect(start.snapshot.log).toEqual([]);
    expectSpectatorMessageRedacted(start, newSession.state);
    const roomMessage = reconnected.messages
      .slice(beforeStart)
      .filter((message) => message.type === "room")
      .at(-1);
    expect(roomMessage?.type === "room" ? roomMessage.room.matchId : null).toBe(newSession.matchId);
  });

  it("does not take a seat or block a second player from joining", async () => {
    const timers = new FakeTimers();
    const store = new MemoryOnlineStore({ now: () => timers.now });
    const manager = new RoomManager({
      store,
      now: () => timers.now,
      schedule: timers.schedule,
      onError: () => {},
      sweepIntervalMs: 0,
    });
    const p1 = new TestConnection("p1");
    await manager.handleMessage(p1, hello("create", { name: "Alice", seed: 7 }));
    const welcome1 = p1.messages.find((message) => message.type === "welcome");
    if (welcome1?.type !== "welcome") throw new Error("missing welcome for p1");
    const code = welcome1.roomCode;

    const spectator = new TestConnection("spectator");
    await manager.handleMessage(spectator, hello("spectate", { roomCode: code }));
    expect(spectator.messages.some((message) => message.type === "welcome")).toBe(true);
    const room = manager.runtime.roomsByCode.get(code)!;
    expect(room.seats.p2).toBeUndefined();
    expect(manager.runtime.presenceFor(room).spectators).toBe(1);

    const p2 = new TestConnection("p2");
    await manager.handleMessage(p2, hello("join", { roomCode: code, name: "Bob" }));
    const welcome2 = p2.messages.find((message) => message.type === "welcome");
    expect(welcome2).toMatchObject({ type: "welcome", role: "player", seat: "p2" });

    const third = new TestConnection("third");
    await manager.handleMessage(third, hello("join", { roomCode: code, name: "Carol" }));
    expect(third.messages.at(-1)).toMatchObject({ type: "error", code: "room_full" });
    expect(manager.runtime.roomView(room).spectatorCount).toBe(1);
  });

  it("drops spectator sockets when the room is discarded", async () => {
    const fixture = await createFixture({ seed: 7 });
    const spectator = new TestConnection("spectator");
    await attachSpectator(fixture, spectator);
    const room = activeRoom(fixture);
    await fixture.manager.runtime.sweepExpired();
    fixture.manager.runtime.notifyRoomDiscarded(room);
    expect(fixture.manager.runtime.roomView(room).spectatorCount).toBe(0);
    expect(spectator.closed).toHaveLength(1);
    expect(spectator.closed[0]?.code).toBe(1000);
  });

  it("integrates over a real WebSocket: spectate, redacted frames and not_allowed", async () => {
    const server: RunningOnlineServer = await startOnlineServer({
      verifyAccessToken: async (token) =>
        token === "test-token" ? { id: "acct-test", email: null, beta: true } : null,
      port: 0,
      heartbeatIntervalMs: 0,
    });
    const waitFor = async <T>(
      probe: () => T | undefined | null | false,
      label: string,
      timeout = 5_000,
    ): Promise<T> => {
      const deadline = Date.now() + timeout;
      for (;;) {
        const value = probe();
        if (value !== undefined && value !== null && value !== false) return value;
        if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    };
    const client = () => {
      const ws = new WsClient(server.wsUrl);
      const messages: ServerMessage[] = [];
      ws.on("message", (data) => {
        const raw = Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
        const parsed = parseServerMessage(raw);
        if (parsed.ok) messages.push(parsed.message);
      });
      ws.on("error", () => {});
      return {
        ws,
        messages,
        async open() {
          await waitFor(() => (ws.readyState === 1 ? true : undefined), "open");
        },
        send(message: ClientMessage) {
          const outgoing =
            message.type === "hello" || message.type === "queue"
              ? { ...message, authToken: "test-token" }
              : message;
          ws.send(JSON.stringify(outgoing));
        },
        close() {
          ws.close();
        },
      };
    };
    try {
      const p1 = client();
      await p1.open();
      p1.send(hello("create", { name: "Alice", seed: 7 }));
      const p1Welcome = await waitFor(
        () => p1.messages.find((message) => message.type === "welcome"),
        "p1 welcome",
      );
      if (p1Welcome.type !== "welcome") throw new Error("missing p1 welcome");
      const code = p1Welcome.roomCode;

      const p2 = client();
      await p2.open();
      p2.send(hello("join", { roomCode: code, name: "Bob" }));
      await waitFor(() => p2.messages.find((message) => message.type === "welcome"), "p2 welcome");

      const spectator = client();
      await spectator.open();
      spectator.send(hello("spectate", { roomCode: code }));
      const welcome = await waitFor(
        () => spectator.messages.find((message) => message.type === "welcome"),
        "spectator welcome",
      );
      if (welcome.type !== "welcome") throw new Error("missing spectator welcome");
      expect(welcome.role).toBe("spectator");
      expect(welcome.token).toBeUndefined();
      expect(welcome.room.spectatorCount).toBe(1);

      p1.send({ type: "ready", v: V, ready: true });
      p2.send({ type: "ready", v: V, ready: true });
      const start = await waitFor(
        () => spectator.messages.find((message) => message.type === "matchStart"),
        "spectator matchStart",
      );
      if (start.type !== "matchStart") throw new Error("missing matchStart");
      expect(start.snapshot.legal).toEqual([]);
      expect(start.snapshot.log).toEqual([]);

      spectator.send({
        type: "intent",
        v: V,
        intentId: "ws-spectator-intent",
        expectedSeq: 0,
        intent: { type: "concede", seat: "p1" },
      });
      const error = await waitFor(
        () => spectator.messages.find((message) => message.type === "error"),
        "spectator error",
      );
      if (error.type !== "error") throw new Error("missing error");
      expect(error.code).toBe("not_allowed");
      expect(error.message).toBe(SPECTATOR_READ_ONLY_MESSAGE);

      const room = server.manager.runtime.roomsByCode.get(code)!;
      expect(room.status).toBe("playing");
      expect(room.session?.state.seq).toBe(0);

      const p1State = latestWs(p1.messages);
      expect(p1State?.seq).toBe(0);
      for (const message of spectator.messages) {
        expectSpectatorMessageRedacted(message, room.session!.state);
      }
      for (const message of spectator.messages) {
        if (message.type === "welcome") expect(message.token).toBeUndefined();
      }
      p1.close();
      p2.close();
      spectator.close();
    } finally {
      await server.close();
    }
  });
});

function latestWs(messages: readonly ServerMessage[]): LatestWire | null {
  let current: LatestWire | null = null;
  for (const message of messages) {
    if (message.type === "welcome" && message.snapshot !== undefined) {
      current = fromSnapshot(message.snapshot);
    } else if (message.type === "matchStart") {
      current = fromSnapshot(message.snapshot);
    } else if (message.type === "state") {
      current = {
        matchId: message.matchId,
        seq: message.seq,
        view: message.view,
        legal: message.legal,
      };
    }
  }
  return current;
}
