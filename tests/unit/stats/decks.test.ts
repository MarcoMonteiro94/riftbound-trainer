import { describe, expect, it } from "vitest";
import {
  DEFAULT_GLOBAL_TOP_DECKS_LIMIT,
  DEFAULT_TOP_DECKS_LIMIT,
  compareDeckUsage,
  deckGroupKey,
  deckUsageEntries,
  groupDecksBySnapshot,
  topDecks,
  topDecksForAccount,
  topDecksGlobal,
  validateDeckSnapshot,
  type DeckUsageEntry,
} from "@/lib/stats";
import {
  ALICE,
  ANNIE_DECK,
  BOB,
  CAROL,
  GAREN_DECK,
  OTHER_SAVED_DECK_ID,
  SAVED_DECK_ID,
  customDeck,
  match,
  savedDeck,
} from "./fixtures";

const entry = (
  deck: DeckUsageEntry["deck"],
  result: "win" | "loss",
  finishedAt = 1_000,
  matchId = "m1",
): DeckUsageEntry => ({ deck, result, finishedAt, matchId });

describe("deck group keys (#1047)", () => {
  it("groups saved decks by deck_id regardless of the snapshot name", () => {
    expect(deckGroupKey(savedDeck({ name: "Old name" }))).toBe(
      deckGroupKey(savedDeck({ name: "New name", legend: "Other", champion: "Other" })),
    );
    expect(deckGroupKey(savedDeck({ deckId: OTHER_SAVED_DECK_ID }))).not.toBe(
      deckGroupKey(savedDeck()),
    );
  });

  it("groups starter/custom decks by source + name + legend + champion", () => {
    expect(deckGroupKey(ANNIE_DECK)).toBe(deckGroupKey({ ...ANNIE_DECK }));
    expect(deckGroupKey(customDeck())).toBe(deckGroupKey(customDeck()));
    expect(deckGroupKey(customDeck({ name: "Other" }))).not.toBe(deckGroupKey(customDeck()));
    expect(deckGroupKey(customDeck({ legend: "Garen" }))).not.toBe(deckGroupKey(customDeck()));
    expect(deckGroupKey(customDeck({ champion: "Garen" }))).not.toBe(deckGroupKey(customDeck()));
    expect(deckGroupKey(ANNIE_DECK)).not.toBe(deckGroupKey(customDeck({ name: ANNIE_DECK.name })));
  });

  it("validates snapshot invariants", () => {
    expect(() => validateDeckSnapshot(savedDeck())).not.toThrow();
    expect(() => validateDeckSnapshot(customDeck())).not.toThrow();
    expect(() => validateDeckSnapshot(savedDeck({ deckId: null }))).toThrow(/deckId/);
    expect(() => validateDeckSnapshot(customDeck({ deckId: SAVED_DECK_ID }))).toThrow(/deckId/);
    expect(() => validateDeckSnapshot(customDeck({ name: "  " }))).toThrow(/name/);
    expect(() => validateDeckSnapshot(customDeck({ legend: "" }))).toThrow(/legend/);
    expect(() => validateDeckSnapshot(customDeck({ champion: "" }))).toThrow(/champion/);
    expect(() => validateDeckSnapshot({ ...customDeck(), source: "other" as never })).toThrow(
      /source/,
    );
  });
});

describe("groupDecksBySnapshot (#1047)", () => {
  it("keeps one group for a renamed saved deck and shows the latest snapshot name", () => {
    const usages = groupDecksBySnapshot([
      entry(savedDeck({ name: "Old name" }), "win", 1_000, "m1"),
      entry(savedDeck({ name: "New name" }), "loss", 2_000, "m2"),
      entry(savedDeck({ name: "New name" }), "win", 3_000, "m3"),
    ]);
    expect(usages).toHaveLength(1);
    expect(usages[0]).toMatchObject({
      source: "saved",
      deckId: SAVED_DECK_ID,
      name: "New name",
      legend: "Annie",
      champion: "Annie",
      games: 3,
      wins: 2,
      losses: 1,
      lowSample: true,
    });
  });

  it("uses match id desc as the tie-break when choosing the latest snapshot", () => {
    const usages = groupDecksBySnapshot([
      entry(savedDeck({ name: "Name A" }), "win", 5_000, "m1"),
      entry(savedDeck({ name: "Name B" }), "loss", 5_000, "m2"),
    ]);
    expect(usages[0]?.name).toBe("Name B");
    expect(usages[0]).toMatchObject({ games: 2, wins: 1, losses: 1 });
  });

  it("keeps snapshots for deleted decks (no catalog lookup) and separates different saved ids", () => {
    const usages = groupDecksBySnapshot([
      entry(savedDeck({ name: "Deleted deck" }), "win", 1_000, "m1"),
      entry(savedDeck({ name: "Deleted deck" }), "loss", 2_000, "m2"),
      entry(savedDeck({ name: "Deleted deck" }), "loss", 3_000, "m3"),
      entry(savedDeck({ deckId: OTHER_SAVED_DECK_ID, name: "Deleted deck" }), "win", 4_000, "m4"),
    ]);
    const deleted = usages.find((usage) => usage.deckId === SAVED_DECK_ID);
    expect(deleted).toMatchObject({
      name: "Deleted deck",
      games: 3,
      wins: 1,
      losses: 2,
      lowSample: true,
    });
    expect(usages.find((usage) => usage.deckId === OTHER_SAVED_DECK_ID)).toMatchObject({
      games: 1,
      wins: 1,
      losses: 0,
    });
  });

  it("groups custom decks by the full snapshot and marks low sample at n < 5", () => {
    const usages = groupDecksBySnapshot([
      entry(customDeck({ name: "Custom" }), "win", 1_000, "m1"),
      entry(customDeck({ name: "Custom" }), "loss", 2_000, "m2"),
      entry(customDeck({ name: "Custom" }), "win", 3_000, "m3"),
      entry(customDeck({ name: "Custom" }), "win", 4_000, "m4"),
      entry(customDeck({ name: "Custom" }), "loss", 5_000, "m5"),
      entry(customDeck({ name: "Custom", champion: "Other" }), "loss", 6_000, "m6"),
    ]);
    const custom = usages.find((usage) => usage.champion === "Annie");
    expect(custom).toMatchObject({ games: 5, wins: 3, losses: 2, lowSample: false });
    expect(usages.find((usage) => usage.champion === "Other")).toMatchObject({
      games: 1,
      wins: 0,
      losses: 1,
      lowSample: true,
    });
  });

  it("orders deterministically by games desc, wins desc and snapshot tie-breaks", () => {
    const entries = [
      entry(customDeck({ name: "Beta" }), "win"),
      entry(customDeck({ name: "Alpha" }), "win"),
      entry(customDeck({ name: "Gamma" }), "win"),
      entry(customDeck({ name: "Gamma" }), "win"),
      entry(customDeck({ name: "Delta" }), "win"),
      entry(customDeck({ name: "Delta" }), "win"),
      entry(customDeck({ name: "Delta" }), "win"),
      entry(customDeck({ name: "Epsilon" }), "loss"),
      entry(customDeck({ name: "Epsilon" }), "win"),
      entry(customDeck({ name: "Epsilon" }), "win"),
    ];
    const usages = groupDecksBySnapshot(entries);
    expect(usages.map((usage) => usage.name)).toEqual([
      "Delta",
      "Epsilon",
      "Gamma",
      "Alpha",
      "Beta",
    ]);
    const shuffled = groupDecksBySnapshot([...entries].reverse());
    expect(shuffled).toEqual(usages);
    expect(compareDeckUsage(usages[0]!, usages[0]!)).toBe(0);
  });

  it("aggregates account-perspective entries or both seats for global stats", () => {
    const records = [
      match({
        matchId: "m1",
        finishedAt: 1_000,
        p1AccountId: ALICE,
        p2AccountId: BOB,
        winnerSeat: "p1",
        winnerAccountId: ALICE,
        p1Deck: savedDeck({ name: "Alice deck" }),
        p2Deck: GAREN_DECK,
      }),
      match({
        matchId: "m2",
        finishedAt: 2_000,
        p1AccountId: CAROL,
        p2AccountId: ALICE,
        winnerSeat: "p1",
        winnerAccountId: CAROL,
        p1Deck: ANNIE_DECK,
        p2Deck: savedDeck({ name: "Alice deck renamed" }),
      }),
    ];
    const aliceEntries = deckUsageEntries(records, ALICE);
    expect(aliceEntries).toHaveLength(2);
    expect(aliceEntries.map((item) => item.result)).toEqual(["win", "loss"]);
    expect(aliceEntries.map((item) => item.matchId)).toEqual(["m1", "m2"]);
    expect(aliceEntries[1]?.deck.name).toBe("Alice deck renamed");

    const aliceTop = topDecksForAccount(records, ALICE, 5);
    expect(aliceTop).toHaveLength(1);
    expect(aliceTop[0]).toMatchObject({
      deckId: SAVED_DECK_ID,
      name: "Alice deck renamed",
      games: 2,
      wins: 1,
      losses: 1,
    });

    const globalEntries = deckUsageEntries(records);
    expect(globalEntries).toHaveLength(4);
    expect(globalEntries.map((item) => item.result)).toEqual(["win", "loss", "win", "loss"]);
    const globalTop = topDecksGlobal(records);
    expect(DEFAULT_GLOBAL_TOP_DECKS_LIMIT).toBe(10);
    expect(globalTop.find((usage) => usage.deckId === SAVED_DECK_ID)).toMatchObject({
      games: 2,
      wins: 1,
      losses: 1,
    });
    expect(globalTop.find((usage) => usage.name === GAREN_DECK.name)).toMatchObject({
      games: 1,
      wins: 0,
      losses: 1,
    });
    expect(globalTop.find((usage) => usage.name === ANNIE_DECK.name)).toMatchObject({
      games: 1,
      wins: 1,
      losses: 0,
    });
  });

  it("returns the top N decks with deterministic limit handling", () => {
    const entries = Array.from({ length: 7 }, (_, index) =>
      entry(
        customDeck({ name: `Deck ${String(index).padStart(2, "0")}` }),
        index % 2 === 0 ? "win" : "loss",
        index,
        `m${index}`,
      ),
    );
    expect(DEFAULT_TOP_DECKS_LIMIT).toBe(5);
    expect(topDecks(entries)).toHaveLength(5);
    expect(topDecks(entries, 2)).toHaveLength(2);
    expect(topDecks(entries, 0)).toEqual([]);
    expect(topDecks(entries, 100)).toHaveLength(7);
    expect(() => topDecks(entries, -1)).toThrow(RangeError);
    expect(() => topDecks(entries, 1.5)).toThrow(RangeError);
    const shuffled = topDecks([...entries].reverse(), 7);
    // 1-0 decks come first (wins desc), then 0-1 decks; ties break by name asc.
    expect(shuffled.map((usage) => usage.name)).toEqual([
      "Deck 00",
      "Deck 02",
      "Deck 04",
      "Deck 06",
      "Deck 01",
      "Deck 03",
      "Deck 05",
    ]);
  });

  it("rejects invalid results and snapshots while grouping", () => {
    expect(() => groupDecksBySnapshot([entry(ANNIE_DECK, "draw" as never)])).toThrow(/result/);
    expect(() => deckUsageEntries([match()], "  ")).toThrow(RangeError);
  });
});
