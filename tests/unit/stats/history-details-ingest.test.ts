import { describe, expect, it } from "vitest";
import { applyIntent, createGame, type GameConfigInput, type Intent } from "@/lib/sim/engine";
import {
  resolveDeckChoice,
  type MatchHistoryDetailsInput,
  type MatchHistoryInput,
  type MatchSession,
} from "@/lib/sim/online";
import { createStatsExtension } from "@/server/online/extensions/stats";
import type { OnlineLogger } from "@/server/online/log";
import type { RoomRuntime } from "@/server/online/room-runtime";
import type { ActiveRoom } from "@/server/online/room-types";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MATCH_ID = "12345678-1234-4234-8234-123456789abc";
const ROOM_ID = "87654321-4321-4321-8321-cba987654321";

const annie = await resolveDeckChoice({ kind: "starter", id: "annie" });
const garen = await resolveDeckChoice({ kind: "starter", id: "garen" });
const defs = { ...annie.defs, ...garen.defs };
const config: GameConfigInput = {
  seed: 7,
  mode: "duel",
  players: { p1: annie.config, p2: garen.config },
  setup: "interactive",
};

interface LogEntry {
  readonly level: string;
  readonly event: string;
  readonly fields: Record<string, unknown>;
}

function finishedState() {
  const setup = createGame(config, defs);
  return applyIntent(setup, { type: "concede", seat: "p2" }, defs).state;
}

const state = finishedState();
const SESSION = {
  matchId: MATCH_ID,
  config,
  defs,
  state,
  reconstructIntents: (): readonly Intent[] => [],
} as unknown as MatchSession;

function activeRoom() {
  return {
    record: {
      id: ROOM_ID,
      code: "HR1282",
      hostSeat: "p1",
      seats: {
        p1: { name: "Alice", tokenHash: "hash-1", accountId: A },
        p2: { name: "Bob", tokenHash: "hash-2", accountId: B },
      },
      practice: false,
      mode: "casual",
      currentMatchId: MATCH_ID,
      rematchVotes: [],
      createdAt: 1_000,
      updatedAt: 1_000,
      expiresAt: 60_000,
    },
    seats: {
      p1: { name: "Alice", tokenHash: "hash-1", accountId: A },
      p2: { name: "Bob", tokenHash: "hash-2", accountId: B },
    },
    resolvedDecks: { p1: annie, p2: garen },
    historyAvailable: undefined as boolean | undefined,
  } as unknown as ActiveRoom;
}

async function runFinish(options: { readonly detailsError?: unknown } = {}) {
  const logs: LogEntry[] = [];
  const logger: OnlineLogger = {
    info: (event, fields) => logs.push({ level: "info", event, fields: fields ?? {} }),
    warn: (event, fields) => logs.push({ level: "warn", event, fields: fields ?? {} }),
    error: (event, fields) => logs.push({ level: "error", event, fields: fields ?? {} }),
  };
  const recorded: MatchHistoryInput[] = [];
  const detailsRecorded: MatchHistoryDetailsInput[] = [];
  const store = {
    getMatch: async () => ({
      id: MATCH_ID,
      roomId: ROOM_ID,
      rematchOf: null,
      config,
      deckLists: { p1: annie.list, p2: garen.list },
      defsHash: "defs",
      intents: [],
      undoneIntents: [],
      seq: 0,
      status: "finished",
      result: { winner: "p1", reason: "concede" },
      finalHash: null,
      createdAt: 1_000,
      updatedAt: 5_000,
    }),
    recordMatchHistory: async (input: MatchHistoryInput) => {
      recorded.push(input);
      return { ...input, createdAt: input.createdAt ?? input.finishedAt };
    },
    recordMatchHistoryDetails: async (input: MatchHistoryDetailsInput) => {
      if (options.detailsError !== undefined) throw options.detailsError;
      detailsRecorded.push(input);
      return { ...input, recordedAt: 5_000 };
    },
  };
  const runtime = { now: () => 5_000, logger, store } as unknown as RoomRuntime;
  const room = activeRoom();
  const extension = createStatsExtension(runtime);
  await extension.onMatchFinished?.(room, SESSION, { finishedAt: 5_000, season: "1970-01" });
  return { logs, recorded, detailsRecorded, room };
}

describe("stats details ingestion (#1282)", () => {
  it("records details after the base history row with the derived deck snapshot", async () => {
    const { logs, recorded, detailsRecorded, room } = await runFinish();
    expect(recorded).toHaveLength(1);
    expect(detailsRecorded).toHaveLength(1);
    expect(detailsRecorded[0]).toMatchObject({
      matchId: MATCH_ID,
      firstPlayer: state.turn.firstPlayer,
      turns: 0,
      p1Score: 0,
      p2Score: 0,
    });
    expect(detailsRecorded[0]!.p1DeckCards.length).toBeGreaterThan(0);
    expect(detailsRecorded[0]!.p2DeckCards.length).toBeGreaterThan(0);
    expect(logs.map((entry) => entry.event)).toEqual(["stats_ingest_recorded"]);
    expect(room.historyAvailable).toBe(true);
  });

  it("logs a redacted failure and still records the base history when details fail", async () => {
    const { logs, recorded, detailsRecorded, room } = await runFinish({
      detailsError: new Error("details store down token=super-secret-token"),
    });
    expect(recorded).toHaveLength(1);
    expect(detailsRecorded).toEqual([]);
    expect(room.historyAvailable).toBe(true);
    expect(logs.map((entry) => entry.event)).toEqual([
      "stats_ingest_recorded",
      "stats_details_failed",
    ]);
    const failure = logs.find((entry) => entry.event === "stats_details_failed")!;
    expect(failure.level).toBe("warn");
    expect(failure.fields).toMatchObject({ matchId: MATCH_ID });
    expect(String(failure.fields.error)).toContain("details store down");
    expect(String(failure.fields.error)).not.toContain("super-secret-token");
    const serialized = JSON.stringify(logs);
    expect(serialized).not.toMatch(/Alice|Bob/);
    expect(serialized).not.toContain(A);
    expect(serialized).not.toContain(B);
  });
});
