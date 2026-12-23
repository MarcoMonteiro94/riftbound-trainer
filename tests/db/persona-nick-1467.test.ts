/**
 * #1467: partida antiga com persona mostra o nick atual da tabela `personas` no
 * histórico, no replay e nas Estatísticas, não o gravado na época.
 */

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getGlobalStats } from "@/lib/db/global-stats";
import { recordMatchHistory } from "@/lib/db/history";
import { getMatchReplay, recordMatchReplay, recordReplaySteps } from "@/lib/db/match-replays";
import { getUserMatchDetail, listUserMatches } from "@/lib/db/user-stats";
import { parseGlobalStatsQueryParams } from "@/lib/stats/global";
import { starterConfig } from "@/lib/sim/cards";
import type { DeckMeta } from "@/lib/sim/online/decks";
import type { MatchReplay } from "@/lib/sim/replay/format";
import { unpack, type FrozenReplay, type ReaderReplay } from "@/lib/sim/replay/frozen";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MATCH = "40000000-0000-4000-8000-000000000001";
const AT = Date.UTC(2032, 3, 10, 12, 0, 0);

let testDb: TestDatabase;

const deck = (source: DeckMeta["source"], legend: string, name: string): DeckMeta => ({
  source,
  deckId: null,
  name,
  legend,
  champion: legend,
});

beforeAll(async () => {
  testDb = await createTestDatabase("rb_persona_nick_1467", { url: requireDatabaseUrl() });
  const { db, sql } = testDb;
  await sql`
    insert into auth.users (id, email, raw_user_meta_data) values
      (${A}, 'alice@test.local', '{"display_name":"Alice"}'::jsonb)`;
  await recordMatchHistory(db, {
    matchId: MATCH,
    roomId: randomUUID(),
    rematchOf: null,
    mode: "casual",
    season: "2032-04",
    startedAt: AT - 60_000,
    finishedAt: AT,
    durationMs: 60_000,
    endReason: "victory",
    winnerSeat: "p1",
    p1AccountId: A,
    p2AccountId: null,
    p1PersonaId: null,
    p2PersonaId: "kuroz7",
    winnerAccountId: A,
    p1Deck: deck("starter", "Annie - Dark Child", "Annie - Dark Child"),
    p2Deck: deck("custom", "Kennen - Heart of the Tempest", "OldNick"),
  });
  const replay: MatchReplay = {
    v: 1,
    config: starterConfig(1) as MatchReplay["config"],
    players: { p1: "Alice", p2: "OldNick" },
    deckLists: { p1: {} as never, p2: {} as never },
    cosmetics: null,
    cardArts: null,
    intents: [],
    defsHash: "defs",
    finalHash: "final",
    engineVersion: "test",
    checkpoints: [],
  };
  await recordMatchReplay(db, MATCH, replay);
  const line = (text: string) => [{ text, minor: false, seat: "p2", card: null }];
  const tables = [{ title: "OldNick" }, { title: "OldNick" }];
  await recordReplaySteps(db, MATCH, {
    v: 1,
    marks: [],
    steps: [
      {
        lines: {
          p1: line("OldNick draws a card"),
          p2: line("You draw a card"),
          spectator: line("OldNick draws a card"),
        },
        tables: { p1: tables, p2: tables },
      },
    ],
  } as unknown as FrozenReplay);
  await sql`update personas set nick = 'NewNick' where id = 'kuroz7'`;
});

afterAll(async () => {
  await testDb?.drop();
});

describe("persona nick in stored matches (#1467)", () => {
  it("shows the current nick in history and in the old replay", async () => {
    const { db } = testDb;
    const list = await listUserMatches(db, {
      accountId: A,
      season: "2032-04",
      mode: "all",
      range: { period: "all", season: null, startMs: null, endMs: null },
      legend: null,
      cursor: null,
      limit: 10,
    });
    const detail = await getUserMatchDetail(db, { accountId: A, matchId: MATCH });
    const found = await getMatchReplay(db, { matchId: MATCH, accountId: A, admin: false });
    expect(list.items[0]?.opponent?.displayName).toBe("NewNick");
    expect(detail?.opponent?.displayName).toBe("NewNick");
    expect(found?.replay.players).toEqual({ p1: "Alice", p2: "NewNick" });
    const steps = unpack(found!.steps!) as ReaderReplay;
    expect(steps.steps[0]!.lines[0]!.text).toBe("NewNick draws a card");
    expect(JSON.stringify(found)).not.toContain("OldNick");
    expect(JSON.stringify(found)).not.toContain("kuroz7");
  });

  it("names the persona deck by its Legend in the public stats", async () => {
    const parsed = parseGlobalStatsQueryParams(new URLSearchParams("season=2032-04&mode=all"));
    if (!parsed.ok) throw new Error(parsed.error);
    const stats = await getGlobalStats(testDb.db, parsed.value);
    const text = JSON.stringify(stats);
    expect(text).toContain('"Kennen"');
    expect(text).not.toContain("OldNick");
  });
});
