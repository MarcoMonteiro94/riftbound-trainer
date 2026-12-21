import { describe, expect, it } from "vitest";
import {
  MemoryOnlineStore,
  deckMetaFromResolved,
  resolveDeckChoice,
  validateMatchHistoryInput,
  type MatchHistoryInput,
} from "@/lib/sim/online";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const DECK = {
  source: "starter",
  deckId: null,
  name: STARTER_DECKS[0]!.name,
  legend: STARTER_DECKS[0]!.legend,
  champion: STARTER_DECKS[0]!.champion,
} as const;
const OTHER_DECK = {
  source: "saved",
  deckId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  name: "Saved",
  legend: "Legend",
  champion: "Champion",
} as const;

function input(overrides: Partial<MatchHistoryInput> = {}): MatchHistoryInput {
  return {
    matchId: "m1",
    roomId: "r1",
    rematchOf: null,
    mode: "casual",
    season: "2026-12",
    startedAt: 1_000,
    finishedAt: 4_000,
    durationMs: 3_000,
    endReason: "victory",
    winnerSeat: "p1",
    p1AccountId: A,
    p2AccountId: B,
    winnerAccountId: A,
    p1Deck: DECK,
    p2Deck: OTHER_DECK,
    createdAt: 4_000,
    ...overrides,
  };
}

describe("match history contract (#1046)", () => {
  it("validates the same invariants as the DB checks", () => {
    expect(() => validateMatchHistoryInput(input())).not.toThrow();
    expect(() => validateMatchHistoryInput(input({ season: "2026-13" }))).toThrow(/season/);
    expect(() => validateMatchHistoryInput(input({ season: "0000-01" }))).toThrow(/season/);
    expect(() => validateMatchHistoryInput(input({ season: "2026-1" }))).toThrow(/season/);
    expect(() => validateMatchHistoryInput(input({ mode: "practice" as never }))).toThrow(/mode/);
    expect(() => validateMatchHistoryInput(input({ durationMs: -1 }))).toThrow(/durationMs/);
    expect(() => validateMatchHistoryInput(input({ endReason: "forfeit" as never }))).toThrow(
      /endReason/,
    );
    expect(() => validateMatchHistoryInput(input({ winnerSeat: "p3" as never }))).toThrow(
      /winnerSeat/,
    );
    expect(() => validateMatchHistoryInput(input({ p2AccountId: A }))).toThrow(/different/);
    expect(() => validateMatchHistoryInput(input({ winnerAccountId: B }))).toThrow(/p1 account/);
    expect(() =>
      validateMatchHistoryInput(input({ winnerSeat: "p2", winnerAccountId: A })),
    ).toThrow(/p2 account/);
    expect(() => validateMatchHistoryInput(input({ p1Deck: { ...DECK, name: "  " } }))).toThrow(
      /name/,
    );
    expect(() =>
      validateMatchHistoryInput(input({ p1Deck: { ...DECK, source: "saved" } })),
    ).toThrow(/deckId/);
    expect(() =>
      validateMatchHistoryInput(input({ p1Deck: { ...DECK, deckId: OTHER_DECK.deckId } })),
    ).toThrow(/deckId/);
    expect(() =>
      validateMatchHistoryInput(
        input({
          p1Deck: { source: "custom", deckId: null, name: "X", legend: "L", champion: "C" },
        }),
      ),
    ).not.toThrow();
  });

  it("derives the deck snapshot from resolved starter, saved and custom choices", async () => {
    const starter = await resolveDeckChoice({ kind: "starter", id: "annie" });
    expect(deckMetaFromResolved(starter)).toEqual({
      source: "starter",
      deckId: null,
      name: STARTER_DECKS[0]!.name,
      legend: STARTER_DECKS[0]!.legend,
      champion: STARTER_DECKS[0]!.champion,
    });
    const starterDeck = STARTER_DECKS[0]!;
    const list: DeckList = {
      legend: starterDeck.legend,
      champion: starterDeck.champion,
      mainDeck: starterDeck.mainDeck.map(({ name, count }) => ({ name, count })),
      runes: starterDeck.runes.map(({ name, count }) => ({ name, count })),
      battlefields: [...starterDeck.battlefields],
    };
    const savedId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const saved = await resolveDeckChoice(
      { kind: "saved", id: savedId },
      { getSavedDeck: async () => ({ name: "Saved", list }) },
    );
    expect(deckMetaFromResolved(saved)).toEqual({
      source: "saved",
      deckId: savedId,
      name: "Saved",
      legend: starterDeck.legend,
      champion: starterDeck.champion,
    });
    const custom = await resolveDeckChoice({ kind: "list", list }, { deckName: "Player 1 deck" });
    expect(deckMetaFromResolved(custom)).toEqual({
      source: "custom",
      deckId: null,
      name: "Player 1 deck",
      legend: starterDeck.legend,
      champion: starterDeck.champion,
    });
  });

  it("stores idempotently by matchId, lists newest first and summarizes per account", async () => {
    const store = new MemoryOnlineStore();
    const first = await store.recordMatchHistory(input({ matchId: "m1", finishedAt: 4_000 }));
    const duplicate = await store.recordMatchHistory(
      input({ matchId: "m1", finishedAt: 9_000, winnerSeat: "p2", winnerAccountId: B }),
    );
    expect(duplicate).toEqual(first);
    expect(await store.listMatchHistory()).toHaveLength(1);

    await store.recordMatchHistory(
      input({
        matchId: "m2",
        mode: "ranked",
        season: "2026-12",
        finishedAt: 4_000,
        winnerSeat: "p2",
        winnerAccountId: B,
      }),
    );
    await store.recordMatchHistory(
      input({ matchId: "m3", mode: "ranked", season: "2027-01", finishedAt: 5_000 }),
    );
    await store.recordMatchHistory(
      input({
        matchId: "m4",
        p1AccountId: B,
        p2AccountId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        winnerSeat: "p2",
        winnerAccountId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        finishedAt: 3_000,
      }),
    );

    // finished_at desc, then match_id desc for ties.
    expect((await store.listMatchHistory()).map((row) => row.matchId)).toEqual([
      "m3",
      "m2",
      "m1",
      "m4",
    ]);
    expect((await store.listMatchHistory({ accountId: A })).map((row) => row.matchId)).toEqual([
      "m3",
      "m2",
      "m1",
    ]);
    expect((await store.listMatchHistory({ mode: "ranked" })).map((row) => row.matchId)).toEqual([
      "m3",
      "m2",
    ]);
    expect((await store.listMatchHistory({ season: "2027-01" })).map((row) => row.matchId)).toEqual(
      ["m3"],
    );
    expect((await store.listMatchHistory({ limit: 2 })).map((row) => row.matchId)).toEqual([
      "m3",
      "m2",
    ]);
    expect(await store.getMatchHistory("m1")).toEqual(first);
    expect(await store.getMatchHistory("missing")).toBeNull();

    expect(await store.getMatchHistorySummary()).toEqual({
      games: 4,
      byMode: { casual: 2, ranked: 2 },
    });
    const forA = await store.getMatchHistorySummary({ accountId: A });
    expect(forA).toEqual({
      games: 3,
      byMode: { casual: 1, ranked: 2 },
      account: {
        accountId: A,
        games: 3,
        wins: 2,
        losses: 1,
        byMode: {
          casual: { games: 1, wins: 1, losses: 0 },
          ranked: { games: 2, wins: 1, losses: 1 },
        },
      },
    });
    expect(await store.getMatchHistorySummary({ accountId: A, mode: "ranked" })).toEqual({
      games: 2,
      byMode: { casual: 0, ranked: 2 },
      account: {
        accountId: A,
        games: 2,
        wins: 1,
        losses: 1,
        byMode: {
          casual: { games: 0, wins: 0, losses: 0 },
          ranked: { games: 2, wins: 1, losses: 1 },
        },
      },
    });
    expect(await store.getMatchHistorySummary({ mode: "casual", season: "2027-01" })).toEqual({
      games: 0,
      byMode: { casual: 0, ranked: 0 },
    });
  });

  it("allows a legacy/defensive null account as long as the winner is coherent", async () => {
    const store = new MemoryOnlineStore();
    const row = await store.recordMatchHistory(
      input({ p1AccountId: null, winnerSeat: "p2", winnerAccountId: B }),
    );
    expect(row.p1AccountId).toBeNull();
    expect(await store.listMatchHistory({ accountId: B })).toHaveLength(1);
    expect(await store.listMatchHistory({ accountId: A })).toEqual([]);
  });
});
