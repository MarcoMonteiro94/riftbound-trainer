import { describe, expect, it } from "vitest";
import { createScenarioController } from "@/lib/sim/client";
import {
  activeTip,
  tipContent,
  tipContext,
  type TipContext,
  type TipId,
} from "@/lib/sim/client/onboarding-tips";

const none = new Set<TipId>();
const seen = (...tips: TipId[]) => new Set(tips);

function ctx(overrides: Partial<TipContext> = {}): TipContext {
  return {
    phase: "main",
    chain: false,
    showdown: false,
    scored: false,
    finished: false,
    firstPlayer: "p1",
    turnNumber: 1,
    ...overrides,
  };
}

describe("activeTip", () => {
  it("shows the mulligan tip during the mulligan", () => {
    const state = createScenarioController("opening").getState();
    const context = tipContext(state);
    expect(context.phase).toBe("mulligan");
    expect(activeTip(context, none)).toBe("mulligan");
    expect(activeTip(context, seen("mulligan"))).toBeNull();
  });

  it("shows the ready / first player tip when setup is done", () => {
    const context = ctx({ phase: "ready", firstPlayer: "p2" });
    expect(activeTip(context, none)).toBe("ready");
    expect(tipContent("ready", context, "p1").body).toContain("Opponent is the First Player");
    expect(tipContent("ready", context, "p2").body).toContain("You are the First Player");
  });

  it("shows the first Main tip on turn 1 until dismissed", () => {
    const state = createScenarioController("main-phase").getState();
    const context = tipContext(state);
    expect(activeTip(context, none)).toBe("firstMain");
    const copy = tipContent("firstMain", context, "p1");
    expect(copy.body).toMatch(/Channel runes/i);
    expect(copy.body).toMatch(/Base/);
    expect(copy.body).toMatch(/Battlefield/);
    expect(activeTip(context, seen("firstMain"))).toBeNull();
  });

  it("stops showing the first Main tip after the first turns", () => {
    expect(activeTip(ctx({ turnNumber: 2 }), none)).toBe("firstMain");
    expect(activeTip(ctx({ turnNumber: 3 }), none)).toBeNull();
    const large = tipContext(createScenarioController("large-hand").getState());
    expect(large.turnNumber).toBeGreaterThan(2);
    expect(activeTip(large, none)).toBeNull();
  });

  it("shows the Chain / Showdown tip while the Chain or a Showdown is active", () => {
    const chain = createScenarioController("spell-on-chain").getState();
    expect(activeTip(tipContext(chain), none)).toBe("firstChain");
    const showdown = createScenarioController("showdown").getState();
    expect(activeTip(tipContext(showdown), none)).toBe("firstChain");
    const copy = tipContent("firstChain", ctx(), "p1");
    expect(copy.body).toMatch(/Chain/);
    expect(copy.body).toMatch(/Priority/);
    expect(copy.body).toMatch(/Showdown/);
  });

  it("shows the first scoring tip once a player has points", () => {
    const context = ctx({ scored: true });
    expect(activeTip(context, seen("firstMain"))).toBe("firstScoring");
    const copy = tipContent("firstScoring", context, "p1");
    expect(copy.body).toMatch(/Conquer|Hold/);
    expect(copy.body).toMatch(/8/);
  });

  it("orders the active tip: setup, then Chain/Showdown, then scoring, then Main", () => {
    expect(activeTip(ctx({ phase: "awaken" }), none)).toBeNull();
    expect(activeTip(ctx({ chain: true, scored: true }), none)).toBe("firstChain");
    expect(activeTip(ctx({ scored: true }), none)).toBe("firstScoring");
  });

  it("stays quiet after the match ends and when all tips were seen", () => {
    expect(activeTip(ctx({ finished: true }), none)).toBeNull();
    const all = seen("mulligan", "ready", "firstMain", "firstChain", "firstScoring");
    expect(activeTip(ctx({ chain: true, scored: true }), all)).toBeNull();
  });
});
