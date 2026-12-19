import { describe, expect, it } from "vitest";
import { createRng } from "../../../scripts/play/property";
import {
  buildFlowReport,
  chooseFlowAction,
  formatFlowReport,
  summarizeLatencies,
  stateSignature,
  type FlowCandidate,
  type FlowMatchResult,
} from "../../../scripts/online-flow/core";

describe("summarizeLatencies", () => {
  it("returns zeros for no samples", () => {
    expect(summarizeLatencies([])).toEqual({ count: 0, p50: 0, p95: 0, max: 0 });
  });

  it("uses nearest-rank percentiles and the max", () => {
    expect(summarizeLatencies([40, 10, 30, 20])).toEqual({
      count: 4,
      p50: 20,
      p95: 40,
      max: 40,
    });
    expect(
      summarizeLatencies([
        5, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100,
      ]),
    ).toEqual({
      count: 20,
      p50: 100,
      p95: 100,
      max: 100,
    });
  });

  it("does not mutate the input", () => {
    const samples = [3, 1, 2];
    summarizeLatencies(samples);
    expect(samples).toEqual([3, 1, 2]);
  });
});

describe("stateSignature", () => {
  const base = {
    url: "http://localhost:3100/online/room/ABCD",
    seq: "4",
    status: "playing",
    turn: "Turn 2",
    logLength: 12,
    logTail: "Annie played Gust",
    buttons: ["End Turn", "Select Gust, playable"],
    decision: "",
    selected: "",
  };

  it("is stable for the same state", () => {
    expect(stateSignature(base)).toBe(stateSignature({ ...base }));
  });

  it("changes when seq, turn, log, DOM buttons, decision or selected card change", () => {
    const signature = stateSignature(base);
    expect(stateSignature({ ...base, seq: "5" })).not.toBe(signature);
    expect(stateSignature({ ...base, turn: "Turn 3" })).not.toBe(signature);
    expect(stateSignature({ ...base, logLength: 13 })).not.toBe(signature);
    expect(stateSignature({ ...base, logTail: "Annie played Flash" })).not.toBe(signature);
    expect(stateSignature({ ...base, buttons: ["End Turn"] })).not.toBe(signature);
    expect(stateSignature({ ...base, decision: "Choose a unit" })).not.toBe(signature);
    expect(stateSignature({ ...base, selected: "Gust" })).not.toBe(signature);
  });
});

describe("chooseFlowAction", () => {
  const hand: FlowCandidate = {
    role: "p1",
    name: "Select Gust, spell, cost 1, ready, playable",
    kind: "hand",
  };
  const endTurn: FlowCandidate = { role: "p1", name: "End Turn", kind: "chain" };
  const pass: FlowCandidate = { role: "p2", name: "Pass", kind: "chain" };

  it("is deterministic for one seed and can choose either role", () => {
    const run = (seed: number) =>
      Array.from(
        { length: 12 },
        () => chooseFlowAction([hand, endTurn, pass], "random", createRng(seed), [])?.key,
      );
    expect(run(9)).toEqual(run(9));
    const rng = createRng(9);
    const all = Array.from(
      { length: 40 },
      () => chooseFlowAction([hand, endTurn, pass], "random", rng, [])?.key,
    );
    expect(new Set(all).size).toBeGreaterThan(1);
  });

  it("greedy plays non-chain actions before passing the turn", () => {
    for (let i = 0; i < 10; i++) {
      expect(chooseFlowAction([hand, endTurn, pass], "greedy", createRng(i), [])?.key).toBe(
        "p1|Select Gust, spell, cost 1, ready, playable",
      );
    }
  });

  it("greedy avoids repeating the same role+name and falls back to a chain action", () => {
    const recent = [
      "p1|Select Gust, spell, cost 1, ready, playable",
      "p1|Select Gust, spell, cost 1, ready, playable",
    ];
    const chosen = chooseFlowAction([hand, endTurn, pass], "greedy", createRng(1), recent);
    expect(chosen?.kind).toBe("chain");
    expect(["End Turn", "Pass"]).toContain(chosen?.name);
  });

  it("returns null with nothing to click", () => {
    expect(chooseFlowAction([], "greedy", createRng(1), [])).toBeNull();
  });
});

describe("flow report", () => {
  const match = (overrides: Partial<FlowMatchResult> = {}): FlowMatchResult => ({
    flow: "quick",
    run: 1,
    seed: 7,
    roles: { p1: "desktop", p2: "mobile", spectator: false },
    status: "completed",
    endedBy: "concede",
    durationMs: 4_200,
    setupSteps: 3,
    actions: 6,
    latencies: summarizeLatencies([100, 200]),
    latencySamplesMs: [100, 200],
    hang: null,
    errors: [],
    artifacts: {
      dir: "out/m1",
      log: "out/m1/flow.log",
      screenshots: [],
      traces: [],
      finalScreenshots: [],
      serverLog: null,
    },
    ...overrides,
  });

  it("counts completed matches, aggregates latencies and collects hangs", () => {
    const hang = {
      kind: "no-progress" as const,
      step: 4,
      action: "End Turn",
      role: "p2" as const,
      url: "http://localhost:3100/online/room/ABCD",
      seq: "9",
      turn: "Turn 2",
      detail: "nothing changed in 8000ms",
      stateBefore: "a",
      stateAfter: "a",
      visibleDialogs: [],
    };
    const report = buildFlowReport(
      [
        match(),
        match({
          flow: "code",
          roles: { p1: "mobile", p2: "desktop", spectator: true },
          status: "failed",
          endedBy: "hang",
          durationMs: 8_000,
          latencySamplesMs: [300],
          latencies: summarizeLatencies([300]),
          hang,
        }),
      ],
      {
        baseUrl: "http://localhost:3100",
        wsUrl: "ws://127.0.0.1:3001/ws",
        seed: 7,
        maxActions: 6,
        actionTimeoutMs: 8000,
        stallTimeoutMs: 15000,
        spectator: true,
        fixturePort: 3001,
        startedAt: "2026-12-19T12:00:00.000Z",
      },
      12_200,
    );
    expect(report.completedMatches).toBe(1);
    expect(report.failedMatches).toBe(1);
    expect(report.durationMs).toBe(12_200);
    expect(report.latencies).toEqual({ count: 3, p50: 200, p95: 300, max: 300 });
    expect(report.hangs).toHaveLength(1);
    expect(report.hangs[0]).toMatchObject({
      flow: "code",
      run: 1,
      kind: "no-progress",
      role: "p2",
      step: 4,
      action: "End Turn",
      url: "http://localhost:3100/online/room/ABCD",
      seq: "9",
    });

    const text = formatFlowReport(report);
    expect(text).toContain("matches: 1 completed, 1 failed");
    expect(text).toContain("p50=200ms");
    expect(text).toContain("p95=300ms");
    expect(text).toContain("quick #1 (desktop vs mobile): completed (concede)");
    expect(text).toContain("code #1 (mobile vs desktop + spectator): failed (hang)");
    expect(text).toContain("no-progress");
    expect(text).toContain("End Turn");
    expect(text).toContain("http://localhost:3100/online/room/ABCD");
  });

  it("says hangs: none when everything completed", () => {
    const report = buildFlowReport(
      [match()],
      {
        baseUrl: "http://localhost:3100",
        wsUrl: "ws://127.0.0.1:3001/ws",
        seed: 7,
        maxActions: 6,
        actionTimeoutMs: 8000,
        stallTimeoutMs: 15000,
        spectator: false,
        fixturePort: null,
        startedAt: "2026-12-19T12:00:00.000Z",
      },
      4_200,
    );
    expect(formatFlowReport(report)).toContain("hangs: none");
  });
});
