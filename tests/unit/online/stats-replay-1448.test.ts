import { describe, expect, it } from "vitest";
import {
  type MatchHistoryDetailsInput,
  type MatchHistoryDetailsRecord,
  type MatchHistoryInput,
  type MatchHistoryRecord,
  type MatchRecord,
  MatchSession,
  deckMetaFromResolved,
  resolveDeckChoice,
} from "@/lib/sim/online";
import type { GameConfigInput } from "@/lib/sim/engine";
import type { MatchReplay } from "@/lib/sim/replay/format";
import type { FrozenReplay } from "@/lib/sim/replay/frozen";
import { createStatsExtension } from "@/server/online/extensions/stats";
import type { OnlineLogger } from "@/server/online/log";
import type { RoomRuntime } from "@/server/online/room-runtime";
import type { ActiveRoom, SeatRuntime } from "@/server/online/room-types";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MATCH_ID = "12345678-1234-4234-8234-123456789abc";
const ROOM_ID = "87654321-4321-4321-8321-cba987654321";
const PERSONA_A = "kuroz7";
const PERSONA_B = "persona-b";

const annie = await resolveDeckChoice({ kind: "starter", id: "annie" });
const garen = await resolveDeckChoice({ kind: "starter", id: "garen" });
const defs = { ...annie.defs, ...garen.defs };
const config: GameConfigInput = {
  seed: 7,
  mode: "duel",
  players: { p1: annie.config, p2: garen.config },
  setup: "interactive",
};

const session = MatchSession.fromConfig(
  config,
  defs,
  { p1: annie.list, p2: garen.list },
  { matchId: MATCH_ID },
);
const conceded = session.apply("p2", {
  intentId: "concede-finish",
  expectedSeq: session.seq,
  intent: { type: "concede", seat: "p2" },
});
if (!conceded.ok) throw new Error(`Could not finish the test session: ${conceded.message}`);

interface LogEntry {
  readonly level: string;
  readonly event: string;
  readonly fields: Record<string, unknown>;
}

class ReplayStore {
  readonly replays: string[] = [];
  readonly steps: string[] = [];
  readonly replayRecords: MatchReplay[] = [];
  readonly stepRecords: FrozenReplay[] = [];

  async getMatch(): Promise<MatchRecord> {
    return {
      id: MATCH_ID,
      roomId: ROOM_ID,
      rematchOf: null,
      deckLists: { p1: annie.list, p2: garen.list },
      deckMeta: { p1: deckMetaFromResolved(annie), p2: deckMetaFromResolved(garen) },
      createdAt: 1_000,
    } as unknown as MatchRecord;
  }

  async recordMatchHistory(input: MatchHistoryInput): Promise<MatchHistoryRecord> {
    return { ...input, createdAt: input.createdAt ?? input.finishedAt } as MatchHistoryRecord;
  }

  async recordMatchHistoryDetails(
    input: MatchHistoryDetailsInput,
  ): Promise<MatchHistoryDetailsRecord> {
    return { ...input, recordedAt: 5_000 } as MatchHistoryDetailsRecord;
  }

  async recordMatchReplay(matchId: string, replay: MatchReplay): Promise<boolean> {
    this.replays.push(matchId);
    this.replayRecords.push(replay);
    return true;
  }

  async recordReplaySteps(matchId: string, frozen: FrozenReplay): Promise<boolean> {
    this.steps.push(matchId);
    this.stepRecords.push(frozen);
    return true;
  }
}

function seat(name: string, mark: { readonly accountId?: string; readonly personaId?: string }) {
  return {
    name,
    tokenHash: `hash-${name}`,
    ...(mark.accountId === undefined ? {} : { accountId: mark.accountId }),
    ...(mark.personaId === undefined ? {} : { personaId: mark.personaId }),
  } satisfies SeatRuntime;
}

function activeRoom(p1: SeatRuntime, p2: SeatRuntime): ActiveRoom {
  return {
    record: {
      id: ROOM_ID,
      code: "REPLAY1",
      hostSeat: "p1",
      seats: { p1, p2 },
      practice: false,
      mode: "casual",
      currentMatchId: MATCH_ID,
      rematchVotes: [],
      createdAt: 1_000,
      updatedAt: 1_000,
      expiresAt: 60_000,
    },
    seats: { p1, p2 },
    resolvedDecks: { p1: annie, p2: garen },
    conns: {},
    ready: {},
    invalidDecks: {},
    seed: 7,
    status: "finished",
    session: session as unknown as MatchSession,
    sentDefs: {},
    rematch: { status: "idle", votes: [] },
  };
}

async function waitUntil(predicate: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 2_000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

async function finish(options: { readonly p1: SeatRuntime; readonly p2: SeatRuntime }) {
  const logs: LogEntry[] = [];
  const logger: OnlineLogger = {
    info: (event, fields) => logs.push({ level: "info", event, fields: fields ?? {} }),
    warn: (event, fields) => logs.push({ level: "warn", event, fields: fields ?? {} }),
    error: (event, fields) => logs.push({ level: "error", event, fields: fields ?? {} }),
  };
  const store = new ReplayStore();
  const runtime = { now: () => 5_000, logger, store } as unknown as RoomRuntime;
  const room = activeRoom(options.p1, options.p2);
  await createStatsExtension(runtime).onMatchFinished?.(room, session, {
    finishedAt: 5_000,
    season: "1970-01",
  });
  return { logs, store };
}

const personasOnlySkip = (logs: readonly LogEntry[]) =>
  logs.filter(
    (entry) => entry.event === "replay_steps_skipped" && entry.fields.reason === "personas_only",
  );

describe("#1448 frozen replay steps only for matches with a person", () => {
  it("persona x persona keeps the match replay but skips the frozen steps", async () => {
    const p1 = seat("Persona A", { personaId: PERSONA_A });
    const p2 = seat("Persona B", { personaId: PERSONA_B });
    const { logs, store } = await finish({ p1, p2 });

    await waitUntil(
      () => store.replays.length === 1 && personasOnlySkip(logs).length === 1,
      "persona replay and skip log",
    );
    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(store.replays).toEqual([MATCH_ID]);
    expect(store.replayRecords[0]?.intents).toHaveLength(1);
    expect(store.replayRecords[0]?.checkpoints.length).toBeGreaterThan(0);
    expect(store.steps).toEqual([]);
    expect(store.stepRecords).toEqual([]);
    expect(personasOnlySkip(logs)).toEqual([
      {
        level: "info",
        event: "replay_steps_skipped",
        fields: { matchId: MATCH_ID, reason: "personas_only" },
      },
    ]);
    expect(logs.some((entry) => entry.event === "replay_steps_recorded")).toBe(false);
  });

  it.each([
    ["person x person", seat("Alice", { accountId: A }), seat("Bob", { accountId: B })],
    [
      "person x persona (persona on p2)",
      seat("Alice", { accountId: A }),
      seat("Persona A", { personaId: PERSONA_A }),
    ],
    [
      "person x persona (persona on p1)",
      seat("Persona A", { personaId: PERSONA_A }),
      seat("Bob", { accountId: B }),
    ],
  ] as const)("%s records both the replay and the frozen steps", async (_label, p1, p2) => {
    const { logs, store } = await finish({ p1, p2 });

    await waitUntil(
      () => store.replays.length === 1 && store.steps.length === 1,
      "match replay and frozen steps",
    );

    expect(store.replays).toEqual([MATCH_ID]);
    expect(store.replayRecords[0]?.intents).toHaveLength(1);
    expect(store.steps).toEqual([MATCH_ID]);
    expect(store.stepRecords[0]?.steps.length).toBeGreaterThan(0);
    expect(personasOnlySkip(logs)).toEqual([]);
    expect(logs).toContainEqual({
      level: "info",
      event: "replay_steps_recorded",
      fields: { matchId: MATCH_ID, steps: expect.any(Number), ms: expect.any(Number) },
    });
  });
});
