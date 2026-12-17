// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  ACTIVE_MATCH_KEY,
  clearActiveMatch,
  clearMatchResults,
  deleteMatchResult,
  MATCH_RESULTS_KEY,
  MAX_MATCH_RESULTS,
  readActiveMatch,
  readMatchResults,
  recordMatchResult,
  writeActiveMatch,
  type ActiveMatch,
  type MatchResult,
} from "@/lib/sim/client/match-store";

const ACTIVE: ActiveMatch = {
  v: 1,
  key: "seed:3:bot:annie:garen:",
  href: "/practice?seed=3&p1=annie&p2=garen&vs=bot&level=normal",
  label: "Annie · Seed 3",
  vs: "bot",
  level: "normal",
  turn: 2,
  intents: [{ type: "mulligan", seat: "p1", cardIds: [] }],
  applied: 1,
  hash: "abc",
};

function result(id: string): MatchResult {
  return {
    id,
    endedAt: "2026-12-17T10:00:00.000Z",
    label: "Annie · Seed 3",
    opponent: "Garen",
    vs: "bot",
    level: "normal",
    seed: 3,
    winner: "p1",
    reason: "points",
    turns: 7,
    href: "/practice?seed=3&p1=annie&p2=garen&vs=bot",
  };
}

beforeEach(() => window.localStorage.clear());

describe("active match", () => {
  it("round-trips and clears", () => {
    writeActiveMatch(ACTIVE);
    expect(readActiveMatch()).toEqual(ACTIVE);
    clearActiveMatch();
    expect(readActiveMatch()).toBeNull();
  });

  it("ignores corrupt or foreign payloads", () => {
    window.localStorage.setItem(ACTIVE_MATCH_KEY, "{not json");
    expect(readActiveMatch()).toBeNull();
    window.localStorage.setItem(ACTIVE_MATCH_KEY, JSON.stringify({ v: 2 }));
    expect(readActiveMatch()).toBeNull();
  });

  it("degrades silently when storage throws (private mode, quota)", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    } as unknown as Storage;
    expect(() => writeActiveMatch(ACTIVE, broken)).not.toThrow();
    expect(readActiveMatch(broken)).toBeNull();
    expect(() => clearActiveMatch(broken)).not.toThrow();
    expect(() => recordMatchResult(result("a"), broken)).not.toThrow();
    expect(readMatchResults(broken)).toEqual([]);
    expect(() => deleteMatchResult("a", broken)).not.toThrow();
    expect(() => writeActiveMatch(ACTIVE, null)).not.toThrow();
    expect(readActiveMatch(null)).toBeNull();
  });
});

describe("match results", () => {
  it("lists the latest first and caps the list", () => {
    for (let i = 0; i < MAX_MATCH_RESULTS + 5; i++) recordMatchResult(result(`r${i}`));
    const list = readMatchResults();
    expect(list).toHaveLength(MAX_MATCH_RESULTS);
    expect(list[0]!.id).toBe(`r${MAX_MATCH_RESULTS + 4}`);
  });

  it("does not duplicate a result recorded twice", () => {
    recordMatchResult(result("a"));
    recordMatchResult(result("a"));
    expect(readMatchResults()).toHaveLength(1);
  });

  it("deletes one result and clears all", () => {
    recordMatchResult(result("a"));
    recordMatchResult(result("b"));
    deleteMatchResult("a");
    expect(readMatchResults().map((r) => r.id)).toEqual(["b"]);
    clearMatchResults();
    expect(readMatchResults()).toEqual([]);
  });

  it("drops malformed entries and notifies listeners", () => {
    window.localStorage.setItem(MATCH_RESULTS_KEY, JSON.stringify([{ id: 1 }, result("ok")]));
    expect(readMatchResults().map((r) => r.id)).toEqual(["ok"]);
    let events = 0;
    const listener = () => (events += 1);
    window.addEventListener("riftbound-match-store-change", listener);
    recordMatchResult(result("n"));
    writeActiveMatch(ACTIVE);
    window.removeEventListener("riftbound-match-store-change", listener);
    expect(events).toBe(2);
  });
});
