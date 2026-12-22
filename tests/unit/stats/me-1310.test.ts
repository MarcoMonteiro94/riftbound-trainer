import { describe, expect, it } from "vitest";
import {
  ME_LEGEND_ERROR,
  parseUserMatchesQueryParams,
  projectUserMatchDetail,
  projectUserMatchItem,
} from "@/lib/me-stats";
import { ALICE, ANNIE_DECK, BOB, GAREN_DECK, match, savedDeck } from "./fixtures";

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const MATCH_UUID = "10000000-0000-4000-8000-000000000001";
const params = (query: string) => new URLSearchParams(query);

describe("legend filter parsing (#1310)", () => {
  it("defaults to no legend and passes a trimmed legend through", () => {
    const plain = parseUserMatchesQueryParams(params(""), NOW);
    expect(plain.ok && plain.value.legend).toBeNull();
    const filtered = parseUserMatchesQueryParams(
      params("legend=%20Annie%20-%20Dark%20Child%20"),
      NOW,
    );
    expect(filtered.ok && filtered.value.legend).toBe("Annie - Dark Child");
  });

  it("filters by season directly (YYYY-MM) or with season=all", () => {
    const november = parseUserMatchesQueryParams(params("season=2026-11"), NOW);
    expect(november.ok && november.value.range).toEqual({
      period: "season",
      season: "2026-11",
      startMs: Date.UTC(2026, 10, 1, 0, 0, 0),
      endMs: Date.UTC(2026, 11, 1, 0, 0, 0) - 1,
    });
    const all = parseUserMatchesQueryParams(params("season=all"), NOW);
    expect(all.ok && all.value.range).toEqual({
      period: "all",
      season: null,
      startMs: null,
      endMs: null,
    });
    const seasonAllWithSeason = parseUserMatchesQueryParams(
      params("period=season&season=all"),
      NOW,
    );
    expect(seasonAllWithSeason.ok && seasonAllWithSeason.value.range.period).toBe("all");
    const forcedPeriod = parseUserMatchesQueryParams(params("period=30d&season=2026-11"), NOW);
    expect(forcedPeriod.ok && forcedPeriod.value.range.period).toBe("30d");
  });

  it("rejects an empty or overlong legend", () => {
    for (const raw of ["", "   ", "x".repeat(121)]) {
      const parsed = parseUserMatchesQueryParams(params(`legend=${encodeURIComponent(raw)}`), NOW);
      expect(parsed).toEqual({ ok: false, field: "legend", error: ME_LEGEND_ERROR });
    }
  });
});

describe("match item score, turns, opponent and privacy (#1310)", () => {
  const ranked = match({
    matchId: MATCH_UUID,
    mode: "ranked",
    p1Deck: savedDeck({ name: "Annie Secret" }),
    p2Deck: { ...GAREN_DECK, name: "GAREN SECRET DECK" },
  });

  it("projects recorded score/turns from either seat and null on old matches", () => {
    const p1 = projectUserMatchItem({
      record: ranked,
      accountId: ALICE,
      opponentDisplayName: "Rival Two",
      detailsRecorded: true,
      p1Score: 8,
      p2Score: 5,
      turns: 9,
      rankedRatings: {
        p1RatingBefore: 1484,
        p1RatingAfter: 1500,
        p2RatingBefore: 1516,
        p2RatingAfter: 1500,
      },
    });
    expect(p1?.score).toEqual({ you: 8, opponent: 5 });
    expect(p1?.turns).toBe(9);
    expect(p1?.ratingDelta).toBe(16);

    const p2 = projectUserMatchItem({
      record: ranked,
      accountId: BOB,
      opponentDisplayName: "Alice",
      detailsRecorded: true,
      p1Score: 8,
      p2Score: 5,
      turns: 9,
      rankedRatings: {
        p1RatingBefore: 1484,
        p1RatingAfter: 1500,
        p2RatingBefore: 1516,
        p2RatingAfter: 1500,
      },
    });
    expect(p2?.score).toEqual({ you: 5, opponent: 8 });
    expect(p2?.result).toBe("loss");

    const legacy = projectUserMatchItem({
      record: ranked,
      accountId: ALICE,
      opponentDisplayName: "Rival Two",
      detailsRecorded: false,
      p1Score: 8,
      p2Score: 5,
      turns: 9,
    });
    expect(legacy?.score).toBeNull();
    expect(legacy?.turns).toBeNull();
  });

  it("returns opponent display name + Legend only, never deck name, cards or hand", () => {
    const item = projectUserMatchItem({
      record: ranked,
      accountId: ALICE,
      opponentDisplayName: "Rival Two",
    });
    expect(item?.opponent).toEqual({
      displayName: "Rival Two",
      legend: GAREN_DECK.legend,
    });
    expect(item?.opponentDeck).toEqual({
      legend: GAREN_DECK.legend,
      champion: GAREN_DECK.champion,
    });
    expect(Object.keys(item!.opponentDeck).sort()).toEqual(["champion", "legend"]);
    expect(Object.keys(item!.opponent!).sort()).toEqual(["displayName", "legend"]);
    const text = JSON.stringify(item);
    expect(text).not.toContain("GAREN SECRET DECK");
    expect(text).not.toContain("hands");
    expect(text).not.toContain("deckList");

    const deleted = projectUserMatchItem({
      record: ranked,
      accountId: ALICE,
      opponentDisplayName: null,
    });
    expect(deleted?.opponent).toBeNull();
    const blank = projectUserMatchItem({
      record: ranked,
      accountId: ALICE,
      opponentDisplayName: "   ",
    });
    expect(blank?.opponent).toEqual({ displayName: "Player", legend: GAREN_DECK.legend });
  });
});

describe("match detail fields (#1310)", () => {
  const base = match({
    matchId: MATCH_UUID,
    mode: "ranked",
    p1Deck: savedDeck({ name: "Annie Secret" }),
    p2Deck: { ...GAREN_DECK, name: "GAREN SECRET DECK" },
  });
  const rankings = {
    p1RatingBefore: 1484,
    p1RatingAfter: 1500,
    p2RatingBefore: 1516,
    p2RatingAfter: 1500,
  };

  it("projects details for the p1 viewer when recorded", () => {
    const detail = projectUserMatchDetail({
      record: base,
      accountId: ALICE,
      opponentDisplayName: "Rival Two",
      rankedRatings: rankings,
      detailsRecorded: true,
      firstPlayer: "p2",
      p1Battlefield: "Zaun Warrens",
      p2Battlefield: "Minefield",
      p1OpeningHand: ["Gust", "Rebuke"],
      p2OpeningHand: ["OPPONENT HAND CARD"],
      p1MulliganReturned: ["Rebuke"],
      p2MulliganReturned: ["OPPONENT HAND CARD"],
      p1Score: 8,
      p2Score: 5,
      turns: 9,
      savedDeckExists: true,
    });
    expect(detail?.details).toEqual({
      firstPlayer: "opponent",
      battlefields: ["Zaun Warrens", "Minefield"],
      openingHand: ["Gust", "Rebuke"],
      mulliganCount: 1,
      points: { before: 1484, after: 1500 },
      deckExists: true,
    });
    const text = JSON.stringify(detail);
    expect(text).not.toContain("OPPONENT HAND CARD");
    expect(text).not.toContain("GAREN SECRET DECK");
  });

  it("projects details from the p2 perspective with own battlefield first and null points in casual", () => {
    const casual = { ...base, mode: "casual" as const };
    const detail = projectUserMatchDetail({
      record: casual,
      accountId: BOB,
      opponentDisplayName: "Alice",
      detailsRecorded: true,
      firstPlayer: "p2",
      p1Battlefield: "Minefield",
      p2Battlefield: "Minefield",
      p1OpeningHand: ["OPPONENT HAND CARD"],
      p2OpeningHand: ["Flash", "Soulgorger"],
      p1MulliganReturned: [],
      p2MulliganReturned: ["Flash"],
      p1Score: 5,
      p2Score: 8,
      turns: 12,
      savedDeckExists: null,
    });
    expect(detail?.details).toEqual({
      firstPlayer: "you",
      battlefields: ["Minefield"],
      openingHand: ["Flash", "Soulgorger"],
      mulliganCount: 1,
      points: null,
      deckExists: true,
    });
    expect(detail?.score).toEqual({ you: 8, opponent: 5 });
    expect(JSON.stringify(detail)).not.toContain("OPPONENT HAND CARD");
  });

  it("returns details null for old matches and flags a deleted saved deck", () => {
    const old = projectUserMatchDetail({
      record: base,
      accountId: ALICE,
      opponentDisplayName: "Rival Two",
      rankedRatings: rankings,
      detailsRecorded: false,
      firstPlayer: "p1",
      p1OpeningHand: ["Gust"],
      savedDeckExists: false,
    });
    expect(old?.details).toBeNull();
    expect(old?.score).toBeNull();
    expect(old?.turns).toBeNull();

    const deletedDeck = projectUserMatchDetail({
      record: base,
      accountId: ALICE,
      opponentDisplayName: "Rival Two",
      detailsRecorded: true,
      firstPlayer: "p1",
      savedDeckExists: false,
    });
    expect(deletedDeck?.details?.deckExists).toBe(false);
    expect(ANNIE_DECK.name).toBeTruthy();
  });
});
