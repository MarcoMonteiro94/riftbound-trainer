import { describe, expect, it } from "vitest";
import type { MatchHistoryInput } from "../../../src/lib/sim/online/history";
import type { MatchRecord } from "../../../src/lib/sim/online/store";
import { createStatsExtension } from "../../../src/server/online/extensions/stats";
import type { OnlineLogger } from "../../../src/server/online/log";
import type { RoomRuntime } from "../../../src/server/online/room-runtime";
import type { ActiveRoom } from "../../../src/server/online/room-types";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MATCH_ID = "12345678-1234-4234-8234-123456789abc";
const ROOM_ID = "87654321-4321-4321-8321-cba987654321";

interface LogEntry {
  readonly level: string;
  readonly event: string;
  readonly fields: Record<string, unknown>;
}

const DECK_P1 = {
  source: "starter" as const,
  deckId: null,
  name: "Annie - Dark Child",
  legend: "Annie - Dark Child",
  champion: "Annie - Fiery",
};
const DECK_P2 = {
  source: "custom" as const,
  deckId: null,
  name: "Bob's secret deck",
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
};

function matchRecord(overrides: Partial<MatchRecord> = {}): MatchRecord {
  return {
    id: MATCH_ID,
    roomId: ROOM_ID,
    rematchOf: null,
    config: {} as MatchRecord["config"],
    deckLists: {} as MatchRecord["deckLists"],
    deckMeta: { p1: DECK_P1, p2: DECK_P2 },
    defsHash: "defs",
    intents: [],
    undoneIntents: [],
    seq: 0,
    status: "finished",
    result: { winner: "p1", reason: "victory" },
    finalHash: null,
    createdAt: 1_000,
    updatedAt: 5_000,
    ...overrides,
  };
}

function activeRoom(overrides: { readonly practice?: boolean; readonly mode?: string } = {}) {
  return {
    record: {
      id: ROOM_ID,
      code: "STATS1",
      hostSeat: "p1",
      seats: {
        p1: { name: "Alice", tokenHash: "hash-1", accountId: A },
        p2: { name: "Bob", tokenHash: "hash-2", accountId: B },
      },
      practice: overrides.practice ?? false,
      mode: overrides.mode ?? "casual",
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
    resolvedDecks: {},
  } as unknown as ActiveRoom;
}

const SESSION = {
  matchId: MATCH_ID,
  state: { status: { kind: "finished", winner: "p1", reason: "victory" } },
} as never;

async function runFinish(
  options: {
    readonly room?: ActiveRoom;
    readonly match?: MatchRecord | null;
    readonly record?: (input: MatchHistoryInput) => Promise<unknown>;
  } = {},
) {
  const logs: LogEntry[] = [];
  const logger: OnlineLogger = {
    info: (event, fields) => logs.push({ level: "info", event, fields: fields ?? {} }),
    warn: (event, fields) => logs.push({ level: "warn", event, fields: fields ?? {} }),
    error: (event, fields) => logs.push({ level: "error", event, fields: fields ?? {} }),
  };
  const recorded: MatchHistoryInput[] = [];
  const store = {
    getMatch: async () => (options.match === undefined ? matchRecord() : options.match),
    recordMatchHistory: async (input: MatchHistoryInput) => {
      recorded.push(input);
      if (options.record !== undefined) return options.record(input);
      return { ...input, createdAt: input.createdAt ?? input.finishedAt };
    },
  };
  const runtime = {
    now: () => 5_000,
    logger,
    store,
  } as unknown as RoomRuntime;
  const extension = createStatsExtension(runtime);
  await extension.onMatchFinished?.(options.room ?? activeRoom(), SESSION, {
    finishedAt: 5_000,
    season: "1970-01",
  });
  return { logs, recorded };
}

describe("stats ingest structured logs (#1049)", () => {
  it("logs success with matchId, mode and season and never player data", async () => {
    const { logs, recorded } = await runFinish();
    expect(recorded).toHaveLength(1);
    expect(logs).toEqual([
      {
        level: "info",
        event: "stats_ingest_recorded",
        fields: { matchId: MATCH_ID, mode: "casual", season: "1970-01" },
      },
    ]);
    const serialized = JSON.stringify(logs);
    expect(serialized).not.toMatch(/Alice|Bob|secret deck/);
    expect(serialized).not.toContain(A);
    expect(serialized).not.toContain(B);
    expect(serialized).not.toContain("hash-1");
    expect(serialized).not.toMatch(/token/i);
  });

  it("logs skipped with reason and matchId for practice, missing account and missing deck", async () => {
    const practice = await runFinish({ room: activeRoom({ practice: true }) });
    expect(practice.recorded).toEqual([]);
    expect(practice.logs).toEqual([
      {
        level: "info",
        event: "stats_ingest_skipped",
        fields: { matchId: MATCH_ID, reason: "practice" },
      },
    ]);

    const room = activeRoom();
    registerMissingAccount(room);
    const missingAccount = await runFinish({ room });
    expect(missingAccount.logs).toEqual([
      {
        level: "info",
        event: "stats_ingest_skipped",
        fields: { matchId: MATCH_ID, reason: "missing_account" },
      },
    ]);

    const missingDeck = await runFinish({
      match: matchRecord({ deckMeta: { p1: DECK_P1, p2: { ...DECK_P2, name: "   " } } }),
    });
    expect(missingDeck.recorded).toEqual([]);
    expect(missingDeck.logs).toEqual([
      {
        level: "info",
        event: "stats_ingest_skipped",
        fields: { matchId: MATCH_ID, reason: "missing_deck" },
      },
    ]);
    expect(JSON.stringify([practice.logs, missingAccount.logs, missingDeck.logs])).not.toContain(A);
  });

  it("logs failed with matchId, reason and a redacted error and never throws", async () => {
    const { logs, recorded } = await runFinish({
      record: async () => {
        throw new Error("Online store recordMatchHistory failed token=super-secret-token");
      },
    });
    expect(recorded).toHaveLength(2);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      level: "error",
      event: "stats_ingest_failed",
      fields: { matchId: MATCH_ID, reason: "store_error" },
    });
    expect(String(logs[0]!.fields.error)).toContain("Online store recordMatchHistory failed");
    expect(String(logs[0]!.fields.error)).not.toContain("super-secret-token");
    const serialized = JSON.stringify(logs);
    expect(serialized).not.toMatch(/Alice|Bob|@/);
    expect(serialized).not.toContain(A);
    expect(serialized).not.toContain(B);
  });
});

function registerMissingAccount(room: ActiveRoom): void {
  const record = room as unknown as { seats: Record<string, { accountId?: string }> };
  record.seats.p2!.accountId = undefined;
}
