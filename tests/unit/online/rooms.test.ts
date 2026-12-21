import { describe, expect, it } from "vitest";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";
import type { GameState, IntentInput } from "@/lib/sim/engine";
import {
  MemoryOnlineStore,
  type ClientMessage,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import {
  RoomManager,
  hashToken,
  reconstructDefs,
  type RoomConnection,
  type RoomManagerOptions,
} from "@/server/online/rooms";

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
  readonly view: GameState;
  readonly legal: readonly IntentInput[];
}

interface RoomFixture {
  readonly manager: RoomManager;
  readonly store: MemoryOnlineStore;
  readonly p1: TestConnection;
  readonly p2: TestConnection;
  readonly code: string;
  readonly token1: string;
  readonly token2: string;
}

const V = 1 as const;

function hello(
  action: "create" | "join" | "resume" | "spectate",
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, ...extra };
}

function starterList(index = 0): DeckList {
  const deck = STARTER_DECKS[index]!;
  return {
    legend: deck.legend,
    champion: deck.champion,
    mainDeck: deck.mainDeck.map(({ name, count }) => ({ name, count })),
    runes: deck.runes.map(({ name, count }) => ({ name, count })),
    battlefields: [...deck.battlefields],
  };
}

async function createFixture(
  seed = 7,
  managerOptions: Partial<RoomManagerOptions> = {},
): Promise<RoomFixture> {
  const store = new MemoryOnlineStore({ now: () => 1_000 });
  const manager = new RoomManager({
    store,
    now: () => 1_000,
    onError: () => {},
    ...managerOptions,
  });
  const p1 = new TestConnection("p1");
  await manager.handleMessage(p1, hello("create", { name: "Alice", seed }));
  const welcome1 = p1.messages.find((message) => message.type === "welcome");
  if (welcome1?.type !== "welcome") throw new Error("missing welcome for p1");
  const token1 = welcome1.token!;
  const code = welcome1.roomCode;
  const p2 = new TestConnection("p2");
  await manager.handleMessage(p2, hello("join", { roomCode: code, name: "Bob" }));
  const welcome2 = p2.messages.find((message) => message.type === "welcome");
  if (welcome2?.type !== "welcome") throw new Error("missing welcome for p2");
  return { manager, store, p1, p2, code, token1, token2: welcome2.token! };
}

async function startMatch(fixture: RoomFixture): Promise<void> {
  await fixture.manager.handleMessage(fixture.p1, { type: "ready", v: V, ready: true });
  await fixture.manager.handleMessage(fixture.p2, { type: "ready", v: V, ready: true });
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

function fromSnapshot(snapshot: MatchSnapshot): LatestWire {
  return {
    matchId: snapshot.matchId,
    seq: snapshot.seq,
    view: snapshot.view,
    legal: snapshot.legal,
  };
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

async function driveToP1Main(fixture: RoomFixture): Promise<LatestWire> {
  let counter = 0;
  for (let step = 0; step < 40; step += 1) {
    const p1State = latest(fixture.p1);
    const p2State = latest(fixture.p2);
    if (p1State !== null && isP1Main(p1State)) return p1State;
    if (p1State !== null) {
      const pick = pickSetupIntent(p1State.legal);
      if (pick !== null) {
        await sendIntent(fixture.manager, fixture.p1, p1State, pick, `drive-${counter++}`);
        continue;
      }
    }
    if (p2State !== null) {
      const pick = pickSetupIntent(p2State.legal);
      if (pick !== null) {
        await sendIntent(fixture.manager, fixture.p2, p2State, pick, `drive-${counter++}`);
        continue;
      }
    }
    throw new Error("No legal intent to drive the setup");
  }
  throw new Error("Setup did not reach the p1 main phase");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

describe("RoomManager", () => {
  it("creates and joins by code with hashed tokens and unique codes", async () => {
    const first = await createFixture();
    expect(first.code).toMatch(/^[A-Z2-9]{4,16}$/);
    expect(first.token1).not.toEqual(first.token2);
    expect(first.token1.length).toBeGreaterThanOrEqual(32);

    const record = await first.store.findRoomByCode(first.code);
    expect(record?.seats.p1?.tokenHash).toBe(hashToken(first.token1));
    expect(record?.seats.p2?.tokenHash).toBe(hashToken(first.token2));
    const stored = JSON.stringify(record);
    expect(stored).not.toContain(first.token1);
    expect(stored).not.toContain(first.token2);

    const second = await createFixture();
    expect(second.code).not.toBe(first.code);
    expect(second.token1).not.toBe(first.token1);
  });

  it("starts the match when both seats are ready with default starters", async () => {
    const fixture = await createFixture(7);
    await startMatch(fixture);

    for (const connection of [fixture.p1, fixture.p2]) {
      const start = connection.messages.find((message) => message.type === "matchStart");
      expect(start?.type).toBe("matchStart");
      if (start?.type !== "matchStart") continue;
      const snapshot = start.snapshot;
      expect(snapshot.seq).toBe(0);
      expect(snapshot.view.turn.phase).toBe("battlefield");
      expect(snapshot.legal.some((intent) => intent.type === "chooseBattlefield")).toBe(true);
      expect(snapshot.log).toEqual([]);
      expect(snapshot.presence.seats.p1).toEqual({ connected: true, name: "Alice" });
      expect(snapshot.presence.seats.p2).toEqual({ connected: true, name: "Bob" });
    }
    const roomMessage = [...fixture.p1.messages]
      .reverse()
      .find((message) => message.type === "room");
    expect(roomMessage?.type).toBe("room");
    if (roomMessage?.type === "room") {
      expect(roomMessage.room.status).toBe("playing");
      expect(roomMessage.room.seed).toBe(7);
      expect(roomMessage.room.matchId).not.toBeNull();
      expect(roomMessage.room.seats.p1?.deck?.legend).toBe("Annie - Dark Child");
      expect(roomMessage.room.seats.p2?.deck?.legend).toBe("Garen - Might of Demacia");
    }
  });

  it("broadcasts per-seat frames without the other seat's hidden hand cards", async () => {
    const fixture = await createFixture(7);
    await startMatch(fixture);
    await driveToP1Main(fixture);
    const p1Start = fixture.p1.messages.find((message) => message.type === "matchStart");
    const p2Start = fixture.p2.messages.find((message) => message.type === "matchStart");
    if (p1Start?.type !== "matchStart" || p2Start?.type !== "matchStart") {
      throw new Error("missing matchStart");
    }
    expect(p1Start).not.toBe(p2Start);
    expect(p1Start.snapshot).not.toBe(p2Start.snapshot);

    const p2State = latest(fixture.p2)!;
    const p2Hand = p2State.view.players.p2.hand;
    expect(p2Hand.length).toBeGreaterThan(0);
    expect(p2Hand.some((id) => id.startsWith("?"))).toBe(false);
    const searchable = (message: ServerMessage) =>
      message.type === "welcome" && message.token !== undefined
        ? { ...message, token: undefined }
        : message;
    const p1Json = JSON.stringify(fixture.p1.messages.map(searchable));
    const tokens = p1Json.match(/(?<![A-Za-z0-9])c\d+(?!\d)/g) ?? [];
    expect(tokens.filter((token) => p2Hand.includes(token as never))).toEqual([]);
    // p1's projected view shows p2's hand only as handles, never real ids.
    expect(latest(fixture.p1)!.view.players.p2.hand.every((id) => id.startsWith("?"))).toBe(true);

    const p2HandDefIds = new Set(
      p2Hand
        .map((cardId) => p2State.view.cards[cardId]?.defId)
        .filter((defId): defId is string => defId !== undefined && defId !== "__hidden__"),
    );
    const p1KnownDefs = new Set<string>();
    for (const message of fixture.p1.messages) {
      if (message.type === "welcome" && message.snapshot !== undefined) {
        for (const defId of Object.keys(message.snapshot.defs)) p1KnownDefs.add(defId);
      } else if (message.type === "matchStart") {
        for (const defId of Object.keys(message.snapshot.defs)) p1KnownDefs.add(defId);
      } else if (message.type === "state") {
        for (const defId of Object.keys(message.defsAdded)) p1KnownDefs.add(defId);
      }
    }
    const hiddenDefIds = [...p2HandDefIds].filter((defId) => !p1KnownDefs.has(defId));
    if (hiddenDefIds.length > 0) {
      const pattern = new RegExp(
        `(?<![A-Za-z0-9_-])(?:${hiddenDefIds.map(escapeRegExp).join("|")})(?![A-Za-z0-9_-])`,
      );
      expect(pattern.test(p1Json)).toBe(false);
    }
  });

  it("rejects room full, wrong tokens, invalid decks and unbound actions", async () => {
    const fixture = await createFixture(7);
    const third = new TestConnection("third");
    await fixture.manager.handleMessage(
      third,
      hello("join", { roomCode: fixture.code, name: "Carol" }),
    );
    expect(third.messages.at(-1)).toMatchObject({ type: "error", code: "room_full" });
    expect(third.messages.some((message) => message.type === "welcome")).toBe(false);

    const badToken = new TestConnection("bad");
    await fixture.manager.handleMessage(
      badToken,
      hello("resume", { roomCode: fixture.code, token: "wrong-token" }),
    );
    expect(badToken.messages.at(-1)).toMatchObject({ type: "error", code: "unauthorized" });

    const missingToken = new TestConnection("missing");
    await fixture.manager.handleMessage(missingToken, hello("resume", { roomCode: fixture.code }));
    expect(missingToken.messages.at(-1)).toMatchObject({ type: "error", code: "unauthorized" });

    const unbound = new TestConnection("unbound");
    await fixture.manager.handleMessage(unbound, { type: "ready", v: V, ready: true });
    expect(unbound.messages.at(-1)).toMatchObject({ type: "error", code: "unauthorized" });

    const spectator = new TestConnection("spectator");
    await fixture.manager.handleMessage(spectator, hello("spectate", { roomCode: fixture.code }));
    expect(spectator.messages.find((message) => message.type === "welcome")).toMatchObject({
      type: "welcome",
      role: "spectator",
    });

    const invalidDeck = new TestConnection("invalid-deck");
    await fixture.manager.handleMessage(
      invalidDeck,
      hello("create", {
        name: "Dana",
        deck: {
          kind: "list",
          list: { legend: "Nope", champion: "Nope", mainDeck: [], runes: [], battlefields: [] },
        },
      }),
    );
    expect(invalidDeck.messages.at(-1)).toMatchObject({ type: "error", code: "invalid_deck" });

    await fixture.manager.handleMessage(fixture.p1, { type: "ping", v: V, nonce: 7 });
    expect(fixture.p1.messages.at(-1)).toMatchObject({ type: "pong", nonce: 7 });
  });

  it("rejects forged seats and stale seq, serializes races and dedupes intent ids", async () => {
    const fixture = await createFixture(7);
    await startMatch(fixture);
    const start = latest(fixture.p1)!;
    const p1Pick = start.legal.find((intent) => intent.type === "chooseBattlefield")!;
    const p2Pick = latest(fixture.p2)!.legal.find((intent) => intent.type === "chooseBattlefield")!;

    await fixture.manager.handleMessage(fixture.p1, {
      type: "intent",
      v: V,
      intentId: "forged",
      expectedSeq: 0,
      intent: { ...p1Pick, seat: "p2" },
    });
    expect(fixture.p1.messages.at(-1)).toMatchObject({
      type: "rejected",
      code: "seat_mismatch",
      seq: 0,
    });

    await fixture.manager.handleMessage(fixture.p1, {
      type: "intent",
      v: V,
      intentId: "stale",
      expectedSeq: 9,
      intent: p1Pick,
    });
    expect(fixture.p1.messages.at(-1)).toMatchObject({
      type: "rejected",
      code: "stale_seq",
      seq: 0,
    });

    // Two intents racing at seq 0: the queue applies one and rejects the other.
    const raceFirst = fixture.manager.handleMessage(fixture.p1, {
      type: "intent",
      v: V,
      intentId: "race-p1",
      expectedSeq: 0,
      intent: p1Pick,
    });
    const raceSecond = fixture.manager.handleMessage(fixture.p2, {
      type: "intent",
      v: V,
      intentId: "race-p2",
      expectedSeq: 0,
      intent: p2Pick,
    });
    await Promise.all([raceFirst, raceSecond]);
    expect(latest(fixture.p1)?.seq).toBe(1);
    expect(latest(fixture.p2)?.seq).toBe(1);
    expect(
      fixture.p2.messages.filter(
        (message) => message.type === "rejected" && message.code === "stale_seq",
      ),
    ).toHaveLength(1);

    // Retrying the second pick with the fresh seq succeeds.
    const retryState = latest(fixture.p2)!;
    await sendIntent(fixture.manager, fixture.p2, retryState, p2Pick, "race-p2");
    expect(latest(fixture.p1)?.seq).toBe(2);
    expect(latest(fixture.p2)?.seq).toBe(2);

    const p1MessageCount = fixture.p1.messages.length;
    const p2MessageCount = fixture.p2.messages.length;
    // Duplicate intentId does not advance the state nor rebroadcast.
    await fixture.manager.handleMessage(fixture.p2, {
      type: "intent",
      v: V,
      intentId: "race-p2",
      expectedSeq: 1,
      intent: p2Pick,
    });
    expect(latest(fixture.p1)?.seq).toBe(2);
    expect(latest(fixture.p2)?.seq).toBe(2);
    expect(fixture.p1.messages).toHaveLength(p1MessageCount);
    expect(fixture.p2.messages).toHaveLength(p2MessageCount);
    expect(fixture.p2.messages.some((message) => message.type === "rejected")).toBe(true);
  });

  it("closes the old socket with 4001 on resume and stops sending it states", async () => {
    const fixture = await createFixture(7);
    await startMatch(fixture);
    const oldP2 = fixture.p2;
    const beforeOldCount = oldP2.messages.length;

    const newP2 = new TestConnection("p2-new", "test-p2");
    await fixture.manager.handleMessage(
      newP2,
      hello("resume", { roomCode: fixture.code, token: fixture.token2 }),
    );
    expect(oldP2.closed).toContainEqual({ code: 4001, reason: "replaced" });
    const welcome = newP2.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type === "welcome") {
      expect(welcome.seat).toBe("p2");
      expect(welcome.snapshot?.seq).toBe(0);
    }
    // The old socket closing afterwards must not mark the new connection offline.
    await fixture.manager.handleDisconnect(oldP2);
    const presence = [...newP2.messages].reverse().find((message) => message.type === "presence");
    expect(presence?.type).toBe("presence");
    if (presence?.type === "presence") {
      expect(presence.presence.seats.p2.connected).toBe(true);
    }
    const oldCountAfterResume = oldP2.messages.length;

    const p1State = latest(fixture.p1)!;
    const pick = p1State.legal.find((intent) => intent.type === "chooseBattlefield")!;
    await sendIntent(fixture.manager, fixture.p1, p1State, pick, "after-replace");
    expect(latest(fixture.p1)?.seq).toBe(1);
    expect(latest(newP2)?.seq).toBe(1);
    expect(oldP2.messages).toHaveLength(oldCountAfterResume);
    expect(oldP2.messages.length).toBeGreaterThanOrEqual(beforeOldCount);
  });

  it("rejects a resume token from another account without closing the legit seat connection (#1174)", async () => {
    const fixture = await createFixture(7);
    await startMatch(fixture);
    const beforeP1Count = fixture.p1.messages.length;

    const intruder = new TestConnection("intruder", "other-account");
    await fixture.manager.handleMessage(
      intruder,
      hello("resume", { roomCode: fixture.code, token: fixture.token1 }),
    );
    expect(intruder.messages).toContainEqual({
      type: "error",
      v: V,
      code: "unauthorized",
      message: "Seat belongs to another account",
    });
    expect(intruder.messages.some((message) => message.type === "welcome")).toBe(false);
    expect(fixture.p1.closed).toEqual([]);
    expect(fixture.p1.messages).toHaveLength(beforeP1Count);

    // A keeps playing on the same socket after the rejected takeover.
    const p1State = latest(fixture.p1)!;
    const pick = p1State.legal.find((intent) => intent.type === "chooseBattlefield")!;
    await sendIntent(fixture.manager, fixture.p1, p1State, pick, "after-mismatch");
    expect(latest(fixture.p1)?.seq).toBe(1);
    expect(fixture.manager.runtime.bindingOf(fixture.p1)?.seat).toBe("p1");
  });

  it("resumes after five actions while disconnected with the final snapshot and continues", async () => {
    const fixture = await createFixture(7);
    await startMatch(fixture);
    await driveToP1Main(fixture);

    await fixture.manager.handleDisconnect(fixture.p2);
    const oldP2Count = fixture.p2.messages.length;
    const startSeq = latest(fixture.p1)!.seq;

    let counter = 0;
    for (let rune = 0; rune < 4; rune += 1) {
      const current = latest(fixture.p1)!;
      const pick = current.legal.find((intent) => intent.type === "activateRune");
      if (pick === undefined) throw new Error(`missing activateRune for action ${rune + 1}`);
      await sendIntent(fixture.manager, fixture.p1, current, pick, `five-${counter++}`);
      expect(latest(fixture.p1)?.seq).toBe(startSeq + rune + 1);
    }
    const beforeEnd = latest(fixture.p1)!;
    const endTurn = beforeEnd.legal.find((intent) => intent.type === "endTurn");
    if (endTurn === undefined) throw new Error("missing endTurn");
    await sendIntent(fixture.manager, fixture.p1, beforeEnd, endTurn, `five-${counter++}`);
    const finalSeq = startSeq + 5;
    expect(latest(fixture.p1)?.seq).toBe(finalSeq);
    expect(latest(fixture.p1)?.view.turn.phase).toBe("ending");
    expect(fixture.p2.messages).toHaveLength(oldP2Count);

    const resumed = new TestConnection("p2-resumed", "test-p2");
    await fixture.manager.handleMessage(
      resumed,
      hello("resume", { roomCode: fixture.code, token: fixture.token2 }),
    );
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    if (welcome?.type !== "welcome") throw new Error("missing welcome");
    expect(welcome.snapshot?.seq).toBe(finalSeq);
    expect(welcome.snapshot?.view.status.kind).toBe("playing");
    expect(welcome.snapshot?.presence.seats.p2.connected).toBe(true);
    expect(welcome.snapshot?.log).toHaveLength(finalSeq);

    // The match continues live: p1 passes in the ending phase, p2 gets priority
    // and answers with its own pass (the resumed socket drives the match on).
    const p1BeforePass = latest(fixture.p1)!;
    const p1Pass = p1BeforePass.legal.find((intent) => intent.type === "passPriority");
    if (p1Pass === undefined) throw new Error("p1 cannot pass priority");
    await sendIntent(fixture.manager, fixture.p1, p1BeforePass, p1Pass, "after-resume-pass");
    expect(latest(resumed)?.seq).toBe(finalSeq + 1);
    const p2State = latest(resumed)!;
    const p2Pass = p2State.legal.find((intent) => intent.type === "passPriority");
    if (p2Pass === undefined) throw new Error("p2 should have priority after p1 passes");
    await sendIntent(fixture.manager, resumed, p2State, p2Pass, "after-resume-p2-pass");
    expect(latest(resumed)?.seq).toBe(finalSeq + 2);
    expect(latest(fixture.p1)?.seq).toBe(finalSeq + 2);
    expect(latest(resumed)?.view.turn.phase).toBe("main");
    expect(latest(resumed)?.view.turn.turnPlayer).toBe("p2");
  });

  it("validates deck messages in the lobby, blocks ready on invalid decks and unreadies on swap", async () => {
    const fixture = await createFixture(7);
    expect(
      (
        fixture.p1.messages.find((message) => message.type === "welcome") as Extract<
          ServerMessage,
          { type: "welcome" }
        >
      ).room.seed,
    ).toBe(7);

    // Swap to the other starter in the lobby.
    await fixture.manager.handleMessage(fixture.p1, {
      type: "deck",
      v: V,
      deck: { kind: "starter", id: "garen" },
    });
    let room = [...fixture.p1.messages].reverse().find((message) => message.type === "room");
    if (room?.type !== "room") throw new Error("missing room after deck");
    expect(room.room.seats.p1?.deck).toEqual({
      name: "Garen – Might of Demacia",
      legend: "Garen - Might of Demacia",
      champion: "Garen - Commander",
    });
    expect(JSON.stringify(room)).not.toContain("mainDeck");
    expect(JSON.stringify(room)).not.toContain("deckLists");

    // An illegal list clears the seat deck, unreadies and returns the issues.
    const illegal: DeckList = { ...starterList(0), mainDeck: [{ name: "Gust", count: 1 }] };
    await fixture.manager.handleMessage(fixture.p1, {
      type: "deck",
      v: V,
      deck: { kind: "list", list: illegal },
    });
    expect(fixture.p1.messages.at(-1)).toMatchObject({
      type: "error",
      code: "invalid_deck",
      issues: [expect.objectContaining({ code: "main-deck-size" })],
    });
    room = [...fixture.p1.messages].reverse().find((message) => message.type === "room");
    if (room?.type !== "room") throw new Error("missing room after invalid deck");
    expect(room.room.seats.p1?.deck).toBeUndefined();
    expect(room.room.seats.p1?.ready).toBe(false);

    // Ready is blocked while the last deck choice is invalid.
    await fixture.manager.handleMessage(fixture.p1, { type: "ready", v: V, ready: true });
    expect(fixture.p1.messages.at(-1)).toMatchObject({
      type: "error",
      code: "invalid_deck",
      issues: [expect.objectContaining({ code: "main-deck-size" })],
    });
    expect(fixture.p1.messages.some((message) => message.type === "matchStart")).toBe(false);

    // A valid list resolves and allows ready; changing decks drops ready again.
    await fixture.manager.handleMessage(fixture.p1, {
      type: "deck",
      v: V,
      deck: { kind: "list", list: starterList(0) },
    });
    expect(fixture.p1.messages.at(-1)).toMatchObject({ type: "room" });
    await fixture.manager.handleMessage(fixture.p1, { type: "ready", v: V, ready: true });
    await fixture.manager.handleMessage(fixture.p1, {
      type: "deck",
      v: V,
      deck: { kind: "starter", id: "garen" },
    });
    room = [...fixture.p1.messages].reverse().find((message) => message.type === "room");
    if (room?.type !== "room") throw new Error("missing room after swap");
    expect(room.room.seats.p1?.ready).toBe(false);
  });

  it("resolves saved decks through the lookup and fails clearly without one", async () => {
    const withoutLookup = await createFixture(7);
    await withoutLookup.manager.handleMessage(withoutLookup.p1, {
      type: "deck",
      v: V,
      deck: { kind: "saved", id: "deck-1" },
    });
    expect(withoutLookup.p1.messages.at(-1)).toMatchObject({
      type: "error",
      code: "invalid_deck",
      message: "Saved decks need the database",
    });

    const withLookup = await createFixture(7, {
      getSavedDeck: (id) =>
        id === "deck-1" ? { name: "Saved Garen", list: starterList(1) } : null,
    });
    await withLookup.manager.handleMessage(withLookup.p1, {
      type: "deck",
      v: V,
      deck: { kind: "saved", id: "deck-1" },
    });
    const room = [...withLookup.p1.messages].reverse().find((message) => message.type === "room");
    if (room?.type !== "room") throw new Error("missing room after saved deck");
    expect(room.room.seats.p1?.deck).toEqual({
      name: "Saved Garen",
      legend: "Garen - Might of Demacia",
      champion: "Garen - Commander",
    });
    await withLookup.manager.handleMessage(withLookup.p1, {
      type: "deck",
      v: V,
      deck: { kind: "saved", id: "missing" },
    });
    expect(withLookup.p1.messages.at(-1)).toMatchObject({
      type: "error",
      code: "invalid_deck",
      message: 'Saved deck "missing" was not found',
    });
  });

  it("freezes config and deck lists at start and persists the defs union", async () => {
    const fixture = await createFixture(7);
    await fixture.manager.handleMessage(fixture.p1, {
      type: "deck",
      v: V,
      deck: { kind: "starter", id: "annie" },
    });
    await fixture.manager.handleMessage(fixture.p2, {
      type: "deck",
      v: V,
      deck: { kind: "starter", id: "garen" },
    });
    await startMatch(fixture);
    const record = await fixture.store.findRoomByCode(fixture.code);
    const match = await fixture.store.getMatch(record!.currentMatchId!);
    expect(match?.config.setup).toBe("interactive");
    expect(match?.config.seed).toBe(7);
    expect(match?.deckLists.p1).toEqual(starterList(0));
    expect(match?.deckLists.p2).toEqual(starterList(1));
    const defs = reconstructDefs(match!.deckLists);
    expect(JSON.stringify(defs)).toContain("Mystic Poro");
    expect(JSON.stringify(defs)).toContain("Petty Officer");

    await fixture.manager.handleMessage(fixture.p1, {
      type: "deck",
      v: V,
      deck: { kind: "starter", id: "garen" },
    });
    expect(fixture.p1.messages.at(-1)).toMatchObject({
      type: "error",
      code: "not_allowed",
    });
    await fixture.manager.handleMessage(fixture.p1, { type: "ready", v: V, ready: true });
    expect(fixture.p1.messages.at(-1)).toMatchObject({
      type: "error",
      code: "not_allowed",
    });

    // No seat frame carries the deck lists or config.
    for (const connection of [fixture.p1, fixture.p2]) {
      const wire = JSON.stringify(
        connection.messages.map((message) =>
          message.type === "welcome" ? { ...message, token: undefined } : message,
        ),
      );
      expect(wire).not.toContain("deckLists");
      expect(wire).not.toContain('"config"');
    }
    const p1Wire = JSON.stringify(fixture.p1.messages);
    const p2Wire = JSON.stringify(fixture.p2.messages);
    // Hidden main-deck card names never travel before the card is revealed in play.
    expect(p1Wire).not.toContain("Petty Officer");
    expect(p2Wire).not.toContain("Gust");
  });
});
