import { describe, expect, it } from "vitest";
import { projectUserMatchDetail, projectUserMatchItem } from "@/lib/me-stats";
import { ALICE, BOB, match } from "./fixtures";

const MATCH_ID = "14250000-0000-4000-8000-000000000001";

describe("hasReplay projection (#1425)", () => {
  it("defaults to false and exposes only the boolean", () => {
    const record = match({ matchId: MATCH_ID });
    const plain = projectUserMatchItem({ record, accountId: ALICE, opponentDisplayName: "Bob" });
    expect(plain?.hasReplay).toBe(false);
    const flagged = projectUserMatchItem({
      record,
      accountId: ALICE,
      opponentDisplayName: "Bob",
      hasReplay: true,
    });
    expect(flagged?.hasReplay).toBe(true);
    expect(Object.keys(flagged!).sort()).toEqual(
      [
        "durationMs",
        "finishedAt",
        "hasReplay",
        "matchId",
        "mode",
        "opponent",
        "opponentDeck",
        "ratingDelta",
        "reason",
        "result",
        "score",
        "season",
        "startedAt",
        "turns",
        "yourDeck",
      ].sort(),
    );
    expect(JSON.stringify(flagged)).not.toContain("intents");
    expect(JSON.stringify(flagged)).not.toMatch(/persona/i);
  });

  it("carries the same flag on the detail of either seat", () => {
    const record = match({ matchId: MATCH_ID });
    const detail = projectUserMatchDetail({
      record,
      accountId: BOB,
      opponentDisplayName: "Alice",
      hasReplay: true,
      detailsRecorded: true,
      firstPlayer: "p1",
      p1OpeningHand: ["Gust"],
      p2OpeningHand: ["Flash"],
    });
    expect(detail?.hasReplay).toBe(true);
    const without = projectUserMatchDetail({
      record,
      accountId: ALICE,
      opponentDisplayName: "Bob",
    });
    expect(without?.hasReplay).toBe(false);
  });
});
