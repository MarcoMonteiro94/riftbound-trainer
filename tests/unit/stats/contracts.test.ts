import { describe, expect, it } from "vitest";
import type { DeckMeta } from "@/lib/sim/online/decks";
import type { MatchHistoryRecord } from "@/lib/sim/online/history";
import {
  formatRecord,
  summarizeAccountMatches,
  topDecksForAccount,
  type StatsDeckSnapshot,
  type StatsMatchRecord,
} from "@/lib/stats";
import { ALICE, match, savedDeck } from "./fixtures";

// Compile-time contract: MatchHistoryRecord/DeckMeta feed the pure stats layer
// directly without an adapter (S6/S8 consume repository rows as-is).
const fromHistory = (record: MatchHistoryRecord): StatsMatchRecord => record;
const fromDeckMeta = (deck: DeckMeta): StatsDeckSnapshot => deck;

describe("stats contracts for S6-S8 (#1047)", () => {
  it("accepts persisted history records and deck snapshots structurally", () => {
    expect(fromHistory).toBeTypeOf("function");
    expect(fromDeckMeta).toBeTypeOf("function");
    const record = match({
      p1Deck: savedDeck({ name: "Final snapshot" }),
    });
    expect(summarizeAccountMatches([record], ALICE)).toEqual({
      games: 1,
      wins: 1,
      losses: 0,
      winRate: 1,
      byMode: {
        casual: { games: 1, wins: 1, losses: 0, winRate: 1 },
        ranked: { games: 0, wins: 0, losses: 0, winRate: null },
      },
    });
    expect(formatRecord(summarizeAccountMatches([record], ALICE))).toBe("1–0 · 100%");
    expect(topDecksForAccount([record], ALICE)).toEqual([
      expect.objectContaining({ name: "Final snapshot", games: 1, wins: 1, losses: 0 }),
    ]);
  });
});
