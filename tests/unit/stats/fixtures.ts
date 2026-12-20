import type { StatsDeckSnapshot, StatsMatchRecord } from "@/lib/stats";

export const ALICE = "11111111-1111-4111-8111-111111111111";
export const BOB = "22222222-2222-4222-8222-222222222222";
export const CAROL = "33333333-3333-4333-8333-333333333333";
export const SAVED_DECK_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
export const OTHER_SAVED_DECK_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

export const ANNIE_DECK: StatsDeckSnapshot = {
  source: "starter",
  deckId: null,
  name: "Annie Starter",
  legend: "Annie",
  champion: "Annie",
};

export const GAREN_DECK: StatsDeckSnapshot = {
  source: "starter",
  deckId: null,
  name: "Garen Starter",
  legend: "Garen",
  champion: "Garen",
};

export function savedDeck(overrides: Partial<StatsDeckSnapshot> = {}): StatsDeckSnapshot {
  return {
    source: "saved",
    deckId: SAVED_DECK_ID,
    name: "Ranked Annie",
    legend: "Annie",
    champion: "Annie",
    ...overrides,
  };
}

export function customDeck(overrides: Partial<StatsDeckSnapshot> = {}): StatsDeckSnapshot {
  return {
    source: "custom",
    deckId: null,
    name: "Custom Deck",
    legend: "Annie",
    champion: "Annie",
    ...overrides,
  };
}

export function match(overrides: Partial<StatsMatchRecord> = {}): StatsMatchRecord {
  return {
    matchId: "m1",
    mode: "casual",
    season: "2026-12",
    startedAt: 1_000,
    finishedAt: 4_000,
    durationMs: 3_000,
    endReason: "victory",
    winnerSeat: "p1",
    p1AccountId: ALICE,
    p2AccountId: BOB,
    winnerAccountId: ALICE,
    p1Deck: ANNIE_DECK,
    p2Deck: GAREN_DECK,
    ...overrides,
  };
}
