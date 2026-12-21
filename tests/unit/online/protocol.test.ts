import { describe, expect, it } from "vitest";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";
import type { CardDefinitionMap, GameEvent, GameState } from "@/lib/sim/engine";
import {
  MAX_MESSAGE_BYTES,
  MAX_NAME_LENGTH,
  MAX_SERVER_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  clientMessageSchema,
  deckChoiceSchema,
  messageByteLength,
  parseClientMessage,
  parseServerMessage,
  rejectionCodeSchema,
  serverMessageSchema,
  transportErrorCodeSchema,
  type ClientMessage,
  type DeckChoice,
  type MatchSnapshot,
  type RoomView,
  type ServerMessage,
} from "@/lib/sim/online";

function starterList(): DeckList {
  const deck = STARTER_DECKS[0]!;
  return {
    legend: deck.legend,
    champion: deck.champion,
    mainDeck: deck.mainDeck.map(({ name, count }) => ({ name, count })),
    runes: deck.runes.map(({ name, count }) => ({ name, count })),
    battlefields: [...deck.battlefields],
  };
}

const LIST = starterList();

const SNAPSHOT: MatchSnapshot = {
  matchId: "match-1",
  seq: 0,
  view: {} as GameState,
  defs: {} as CardDefinitionMap,
  legal: [{ type: "concede", seat: "p1" }],
  log: [],
  clocks: { actionDeadlineAt: { p1: 123 }, disconnectDeadlineAt: {} },
  presence: {
    seats: { p1: { connected: true, name: "Ada" }, p2: { connected: false, name: "Grace" } },
    spectators: 2,
  },
  rematch: { status: "idle", votes: [] },
  practice: false,
  mode: "casual",
  history: { canUndo: false, canRedo: false, position: 0, total: 0 },
};

const ROOM: RoomView = {
  code: "ABCD2345",
  hostSeat: "p1",
  status: "lobby",
  seats: {
    p1: {
      seat: "p1",
      name: "Ada",
      connected: true,
      ready: false,
      deck: { name: "Annie – Dark Child", legend: "Annie - Dark Child", champion: "Annie - Fiery" },
    },
  },
  matchId: null,
  rematch: { status: "idle", votes: [] },
  spectatorCount: 0,
  canSpectate: true,
  practice: false,
  mode: "casual",
};

const CLIENT_MESSAGES: readonly ClientMessage[] = [
  {
    type: "hello",
    v: PROTOCOL_VERSION,
    action: "create",
    name: "Ada",
    deck: { kind: "starter", id: "annie" },
    seed: 7,
    practice: true,
  },
  { type: "hello", v: 1, action: "join", roomCode: "ABCD2345" },
  { type: "hello", v: 1, action: "resume", roomCode: "ABCD2345", token: "token-1" },
  { type: "hello", v: 1, action: "spectate", roomCode: "ABCD2345" },
  { type: "deck", v: 1, deck: { kind: "list", list: LIST } },
  { type: "deck", v: 1, deck: { kind: "saved", id: "deck-1" } },
  { type: "ready", v: 1, ready: true },
  {
    type: "intent",
    v: 1,
    intentId: "intent-1",
    expectedSeq: 3,
    intent: { type: "concede", seat: "p1" },
  },
  { type: "undo", v: 1, intentId: "undo-1", expectedSeq: 3 },
  { type: "redo", v: 1, intentId: "redo-1", expectedSeq: 4 },
  { type: "rematch", v: 1 },
  { type: "leave", v: 1 },
  {
    type: "queue",
    v: 1,
    action: "join",
    deck: { kind: "starter", id: "garen" },
    name: "Ada",
  },
  { type: "queue", v: 1, action: "cancel" },
  { type: "ping", v: 1, nonce: 42 },
];

const SERVER_MESSAGES: readonly ServerMessage[] = [
  {
    type: "welcome",
    v: 1,
    role: "player",
    seat: "p1",
    roomCode: "ABCD2345",
    token: "token-1",
    room: ROOM,
    snapshot: SNAPSHOT,
  },
  { type: "welcome", v: 1, role: "spectator", roomCode: "ABCD2345", room: ROOM },
  { type: "room", v: 1, room: ROOM },
  { type: "matchStart", v: 1, snapshot: SNAPSHOT },
  {
    type: "state",
    v: 1,
    matchId: "match-1",
    seq: 1,
    view: {} as GameState,
    legal: [],
    defsAdded: {},
    entry: {
      intent: { type: "mulligan", seat: "p1" },
      events: [{ kind: "mulligan", seat: "p1", count: 0 } as GameEvent],
      seen: {},
    },
    clocks: SNAPSHOT.clocks,
    presence: SNAPSHOT.presence,
    rematch: SNAPSHOT.rematch,
    history: SNAPSHOT.history,
  },
  { type: "stateSync", v: 1, snapshot: SNAPSHOT },
  {
    type: "rejected",
    v: 1,
    intentId: "intent-1",
    code: "stale_seq",
    message: "Expected seq 0, but the game is at 3",
    seq: 3,
  },
  { type: "rematch", v: 1, rematch: { status: "waiting", votes: ["p1"] } },
  { type: "presence", v: 1, presence: SNAPSHOT.presence },
  { type: "clocks", v: 1, clocks: SNAPSHOT.clocks },
  {
    type: "queue",
    v: 1,
    state: "matched",
    mode: "casual",
    roomCode: "ABCD2345",
    seat: "p2",
    token: "token-2",
  },
  {
    type: "rankedResult",
    v: 1,
    matchId: "match-1",
    result: {
      matchId: "match-1",
      season: "2026-12",
      previousRating: 1200,
      profile: {
        season: "2026-12",
        rating: 1216,
        peakRating: 1216,
        games: 1,
        wins: 1,
        losses: 0,
      },
    },
    error: null,
  },
  {
    type: "rankedResult",
    v: 1,
    matchId: "match-1",
    result: null,
    error: "Ranked rating is unavailable.",
  },
  { type: "pong", v: 1, nonce: 42, now: 1234 },
  { type: "error", v: 1, code: "room_full", message: "Room is full" },
];

describe("protocol v1", () => {
  it("round-trips ranked ratings in a matched room view and rejects malformed ones", () => {
    const message = {
      type: "room" as const,
      v: PROTOCOL_VERSION,
      room: { ...ROOM, mode: "ranked" as const, ratings: { p1: 1240, p2: 1215 } },
    };
    expect(parseServerMessage(message)).toEqual({ ok: true, message });
    const matched = {
      type: "queue" as const,
      v: PROTOCOL_VERSION,
      state: "matched" as const,
      mode: "ranked" as const,
      roomCode: "ABCD2345",
      seat: "p1" as const,
      token: "token-1",
      ratings: { p1: 1240, p2: 1215 },
    };
    expect(parseServerMessage(matched)).toEqual({ ok: true, message: matched });
    const bad = {
      type: "room",
      v: PROTOCOL_VERSION,
      room: { ...ROOM, mode: "ranked", ratings: { p1: -1 } },
    };
    expect(parseServerMessage(bad).ok).toBe(false);
  });

  it("exports the version and the message size limits", () => {
    expect(PROTOCOL_VERSION).toBe(1);
    expect(MAX_MESSAGE_BYTES).toBe(64 * 1024);
    expect(MAX_SERVER_MESSAGE_BYTES).toBe(1024 * 1024);
    expect(MAX_NAME_LENGTH).toBe(24);
  });

  it.each(CLIENT_MESSAGES)("round-trips client message $type", (message) => {
    const parsed: ClientMessage = clientMessageSchema.parse(message);
    expect(parsed).toEqual(message);
    expect(parseClientMessage(message)).toEqual({ ok: true, message });
    expect(parseClientMessage(JSON.stringify(message))).toEqual({ ok: true, message });
  });

  it.each(SERVER_MESSAGES)("round-trips server message $type", (message) => {
    const parsed: ServerMessage = serverMessageSchema.parse(message);
    expect(parsed).toEqual(message);
    expect(parseServerMessage(message)).toEqual({ ok: true, message });
    expect(parseServerMessage(JSON.stringify(message))).toEqual({ ok: true, message });
  });

  it("accepts a finished snapshot carrying the own Ranked result and rejects malformed ones", () => {
    const message: ServerMessage = {
      type: "welcome",
      v: PROTOCOL_VERSION,
      role: "player",
      seat: "p1",
      roomCode: "ABCD2345",
      room: ROOM,
      snapshot: {
        ...SNAPSHOT,
        mode: "ranked",
        rankedResult: {
          matchId: "match-1",
          season: "2026-12",
          previousRating: 1495,
          profile: {
            season: "2026-12",
            rating: 1511,
            peakRating: 1511,
            games: 3,
            wins: 2,
            losses: 1,
          },
        },
      },
    };
    expect(parseServerMessage(message)).toEqual({ ok: true, message });
    const bad = {
      type: "rankedResult",
      v: 1,
      matchId: "match-1",
      result: { matchId: "match-1", season: "2026-12", previousRating: -1, profile: SNAPSHOT },
      error: null,
    };
    expect(parseServerMessage(bad).ok).toBe(false);
  });

  it("round-trips the finished room history availability flag", () => {
    for (const historyAvailable of [true, false]) {
      const message: ServerMessage = {
        type: "room",
        v: PROTOCOL_VERSION,
        room: { ...ROOM, status: "finished", historyAvailable },
      };
      expect(parseServerMessage(message)).toEqual({ ok: true, message });
      expect(parseServerMessage(JSON.stringify(message))).toEqual({ ok: true, message });
    }
  });

  it("accepts every DeckChoice kind", () => {
    const choices: readonly DeckChoice[] = [
      { kind: "starter", id: "annie" },
      { kind: "starter", id: "garen" },
      { kind: "saved", id: "saved-1" },
      { kind: "list", list: LIST },
    ];
    for (const choice of choices) {
      expect(deckChoiceSchema.parse(choice)).toEqual(choice);
    }
  });

  it("rejects malformed client payloads", () => {
    const malformed: readonly unknown[] = [
      { type: "ping", v: 2, nonce: 1 },
      { type: "ping", nonce: 1 },
      { type: "nope", v: 1 },
      { type: "ready", v: 1, ready: "yes" },
      {
        type: "intent",
        v: 1,
        intentId: "i1",
        expectedSeq: -1,
        intent: { type: "concede", seat: "p1" },
      },
      {
        type: "intent",
        v: 1,
        intentId: "",
        expectedSeq: 0,
        intent: { type: "concede", seat: "p1" },
      },
      {
        type: "intent",
        v: 1,
        intentId: "i1",
        expectedSeq: 0,
        intent: { type: "concede", seat: "p3" },
      },
      { type: "intent", v: 1, intentId: "i1", expectedSeq: 0, intent: "nope" },
      { type: "hello", v: 1, action: "create", name: "x".repeat(MAX_NAME_LENGTH + 1) },
      { type: "hello", v: 1, action: "join", roomCode: "bad code" },
      { type: "hello", v: 1, action: "create", seed: -1 },
      { type: "queue", v: 1, action: "join", deck: { kind: "starter", id: "unknown" } },
      {
        type: "deck",
        v: 1,
        deck: { kind: "list", list: { ...LIST, mainDeck: [{ name: "x", count: 0 }] } },
      },
      {
        type: "deck",
        v: 1,
        deck: { kind: "list", list: { ...LIST, unknown: true } },
      },
      { type: "ping", v: 1, nonce: 1, extra: true },
    ];
    for (const payload of malformed) {
      expect(clientMessageSchema.safeParse(payload).success).toBe(false);
    }
  });

  it("rejects malformed server payloads", () => {
    const malformed: readonly unknown[] = [
      { ...SERVER_MESSAGES[0], v: 2 },
      { type: "error", v: 1, code: "nope", message: "x" },
      { type: "rejected", v: 1, code: "stale_seq", message: "x" },
      {
        type: "presence",
        v: 1,
        presence: { seats: { p1: { connected: true, name: "Ada" } }, spectators: 0 },
      },
      {
        type: "clocks",
        v: 1,
        clocks: { actionDeadlineAt: {}, disconnectDeadlineAt: { p3: 1 } },
      },
      { type: "rematch", v: 1, rematch: { status: "waiting", votes: ["p3"] } },
      { type: "pong", v: 1, nonce: 1 },
      { type: "welcome", v: 1, role: "player", seat: "p1", room: ROOM },
      {
        type: "state",
        v: 1,
        matchId: "match-1",
        seq: 0,
        view: {},
        legal: [],
        defsAdded: {},
        clocks: SNAPSHOT.clocks,
        presence: SNAPSHOT.presence,
        rematch: SNAPSHOT.rematch,
      },
    ];
    for (const payload of malformed) {
      expect(serverMessageSchema.safeParse(payload).success).toBe(false);
    }
  });

  it("rejects oversized messages", () => {
    const oversizedIntent = {
      type: "intent",
      v: 1,
      intentId: "i1",
      expectedSeq: 0,
      intent: {
        type: "decide",
        seat: "p1",
        decisionId: "d1",
        answer: "x".repeat(MAX_MESSAGE_BYTES),
      },
    };
    expect(clientMessageSchema.safeParse(oversizedIntent).success).toBe(false);
    expect(parseClientMessage(oversizedIntent)).toMatchObject({
      ok: false,
      code: "message_too_large",
    });

    const oversizedRaw = JSON.stringify({
      type: "ping",
      v: 1,
      nonce: 1,
      pad: "x".repeat(MAX_MESSAGE_BYTES),
    });
    expect(parseClientMessage(oversizedRaw)).toMatchObject({
      ok: false,
      code: "message_too_large",
    });

    const oversizedServer = {
      type: "error",
      v: 1,
      code: "internal_error",
      message: "x".repeat(MAX_SERVER_MESSAGE_BYTES),
    };
    expect(serverMessageSchema.safeParse(oversizedServer).success).toBe(false);
    expect(parseServerMessage(oversizedServer)).toMatchObject({
      ok: false,
      code: "message_too_large",
    });
  });

  it("accepts a spectator welcome snapshot above 64 KiB up to the server limit", () => {
    const snapshot: MatchSnapshot = {
      ...SNAPSHOT,
      view: { pad: "x".repeat(100 * 1024) } as unknown as GameState,
    };
    const message: ServerMessage = {
      type: "welcome",
      v: 1,
      role: "spectator",
      roomCode: ROOM.code,
      room: ROOM,
      snapshot,
    };
    const raw = JSON.stringify(message);
    expect(messageByteLength(raw)).toBeGreaterThan(MAX_MESSAGE_BYTES);
    expect(messageByteLength(raw)).toBeLessThan(MAX_SERVER_MESSAGE_BYTES);
    expect(serverMessageSchema.safeParse(message).success).toBe(true);
    expect(parseServerMessage(raw)).toEqual({ ok: true, message });
    expect(parseServerMessage(message)).toEqual({ ok: true, message });
  });

  it("rejects server messages above the server limit while keeping the client limit at 64 KiB", () => {
    const absurd: ServerMessage = {
      type: "welcome",
      v: 1,
      role: "spectator",
      roomCode: ROOM.code,
      room: ROOM,
      snapshot: {
        ...SNAPSHOT,
        view: { pad: "x".repeat(MAX_SERVER_MESSAGE_BYTES) } as unknown as GameState,
      },
    };
    expect(serverMessageSchema.safeParse(absurd).success).toBe(false);
    expect(parseServerMessage(JSON.stringify(absurd))).toMatchObject({
      ok: false,
      code: "message_too_large",
      message: `Message exceeds ${MAX_SERVER_MESSAGE_BYTES} bytes`,
    });
    expect(parseServerMessage(absurd)).toMatchObject({
      ok: false,
      code: "message_too_large",
    });

    const mediumClient = {
      type: "intent",
      v: 1,
      intentId: "i1",
      expectedSeq: 0,
      intent: {
        type: "decide",
        seat: "p1",
        decisionId: "d1",
        answer: "x".repeat(100 * 1024),
      },
    };
    expect(messageByteLength(mediumClient)).toBeGreaterThan(MAX_MESSAGE_BYTES);
    expect(messageByteLength(mediumClient)).toBeLessThan(MAX_SERVER_MESSAGE_BYTES);
    expect(parseClientMessage(mediumClient)).toMatchObject({
      ok: false,
      code: "message_too_large",
      message: `Message exceeds ${MAX_MESSAGE_BYTES} bytes`,
    });
  });

  it("distinguishes an unsupported version and bad JSON", () => {
    expect(parseClientMessage({ type: "ping", v: 2, nonce: 1 })).toMatchObject({
      ok: false,
      code: "unsupported_version",
    });
    expect(parseServerMessage({ type: "pong", v: 2, nonce: 1, now: 1 })).toMatchObject({
      ok: false,
      code: "unsupported_version",
    });
    expect(parseClientMessage("{")).toMatchObject({ ok: false, code: "invalid_message" });
    expect(parseServerMessage("not json")).toMatchObject({ ok: false, code: "invalid_message" });
  });

  it("knows the transport and rejection codes", () => {
    expect(transportErrorCodeSchema.safeParse("seat_mismatch").success).toBe(true);
    expect(transportErrorCodeSchema.safeParse("no_priority").success).toBe(false);
    expect(rejectionCodeSchema.safeParse("no_priority").success).toBe(true);
    expect(rejectionCodeSchema.safeParse("room_full").success).toBe(true);
    expect(rejectionCodeSchema.safeParse("not_a_code").success).toBe(false);
  });

  it("parses an invalid_deck error with deck issues", () => {
    const message: ServerMessage = {
      type: "error",
      v: 1,
      code: "invalid_deck",
      message: "The Main Deck has 1 card; the minimum is 40.",
      issues: [{ code: "main-deck-size", message: "The Main Deck has 1 card." }],
    };
    expect(serverMessageSchema.safeParse(message).success).toBe(true);
    const parsed = parseServerMessage(message);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const error = parsed.message as Extract<ServerMessage, { type: "error" }>;
      expect(error.issues).toEqual([
        { code: "main-deck-size", message: "The Main Deck has 1 card." },
      ]);
    }
    expect(
      serverMessageSchema.safeParse({
        ...message,
        issues: [{ code: "x" }],
      }).success,
    ).toBe(false);
  });

  it("rejects out-of-range and non-integer seeds on hello create", () => {
    for (const seed of [-1, 0x100000000, 1.5, "7"]) {
      expect(parseClientMessage({ type: "hello", v: 1, action: "create", seed }).ok).toBe(false);
    }
    expect(parseClientMessage({ type: "hello", v: 1, action: "create", seed: 0xffffffff }).ok).toBe(
      true,
    );
  });
});

describe("protocol v1 Casual/Ranked additions (#1008)", () => {
  const RANKED_PROFILE = {
    season: "2026-12",
    rating: 1216,
    peakRating: 1216,
    games: 1,
    wins: 1,
    losses: 0,
  };

  it("round-trips queue modes, own position/rating and auth tokens", () => {
    const queueMessages: readonly ClientMessage[] = [
      {
        type: "queue",
        v: 1,
        action: "join",
        name: "Ada",
        deck: { kind: "starter", id: "annie" },
        mode: "ranked",
        authToken: "jwt",
      },
      { type: "queue", v: 1, action: "join", mode: "casual" },
      { type: "hello", v: 1, action: "create", name: "Ada", authToken: "jwt" },
    ];
    for (const message of queueMessages) {
      const parsed: ClientMessage = clientMessageSchema.parse(message);
      expect(parsed).toEqual(message);
      expect(parseClientMessage(JSON.stringify(message))).toEqual({ ok: true, message });
    }
    const serverQueueMessages: readonly ServerMessage[] = [
      {
        type: "queue",
        v: 1,
        state: "waiting",
        mode: "ranked",
        position: 2,
        rating: RANKED_PROFILE,
      },
      { type: "queue", v: 1, state: "cancelled", mode: "casual" },
      {
        type: "queue",
        v: 1,
        state: "matched",
        mode: "ranked",
        roomCode: "ABCD2345",
        seat: "p1",
        token: "seat-token",
      },
    ];
    for (const message of serverQueueMessages) {
      expect(serverMessageSchema.parse(message)).toEqual(message);
      expect(parseServerMessage(JSON.stringify(message))).toEqual({ ok: true, message });
    }
  });

  it("treats missing mode as casual for old clients and servers", () => {
    const queue = parseClientMessage(
      JSON.stringify({ type: "queue", v: 1, action: "join", name: "Ada" }),
    );
    expect(queue).toEqual({
      ok: true,
      message: { type: "queue", v: 1, action: "join", name: "Ada" },
    });
    const broadcast = parseServerMessage(
      JSON.stringify({ type: "queue", v: 1, state: "matched", roomCode: "ABCD2345" }),
    );
    expect(broadcast.ok && broadcast.message.type === "queue" && broadcast.message.mode).toBe(
      "casual",
    );
    const room = parseServerMessage(JSON.stringify({ type: "room", v: 1, room: ROOM }));
    expect(room.ok && room.message.type === "room" && room.message.room.mode).toBe("casual");
  });

  it("rejects unknown modes, bad ratings/seasons/positions and oversized tokens", () => {
    const malformedClient: readonly unknown[] = [
      { type: "queue", v: 1, action: "join", mode: "pro" },
      { type: "queue", v: 1, action: "join", authToken: "x".repeat(4097) },
      { type: "hello", v: 1, action: "create", authToken: "x".repeat(4097) },
    ];
    for (const payload of malformedClient) {
      expect(clientMessageSchema.safeParse(payload).success).toBe(false);
    }
    const malformedServer: readonly unknown[] = [
      {
        type: "queue",
        v: 1,
        state: "waiting",
        mode: "ranked",
        rating: { ...RANKED_PROFILE, season: "2026-13" },
      },
      {
        type: "queue",
        v: 1,
        state: "waiting",
        mode: "ranked",
        rating: { ...RANKED_PROFILE, season: "0000-01" },
      },
      {
        type: "queue",
        v: 1,
        state: "waiting",
        mode: "ranked",
        rating: { ...RANKED_PROFILE, accountId: "acct-leak" },
      },
      { type: "queue", v: 1, state: "waiting", mode: "ranked", position: 0 },
      { type: "queue", v: 1, state: "waiting", mode: "pro" },
      { type: "room", v: 1, room: { ...ROOM, mode: "pro" } },
    ];
    for (const payload of malformedServer) {
      expect(serverMessageSchema.safeParse(payload).success).toBe(false);
    }
  });

  it("exposes account_required as a transport/rejection code", () => {
    expect(transportErrorCodeSchema.safeParse("account_required").success).toBe(true);
    expect(rejectionCodeSchema.safeParse("account_required").success).toBe(true);
    const error = parseServerMessage(
      JSON.stringify({
        type: "error",
        v: 1,
        code: "account_required",
        message: "Sign in to play Ranked",
      }),
    );
    expect(error.ok && error.message.type === "error" && error.message.code).toBe(
      "account_required",
    );
  });
});
