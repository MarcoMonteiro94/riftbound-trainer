import { describe, expect, it } from "vitest";
import { createRng } from "../../../scripts/play/property";
import {
  buildFlowReport,
  chooseFlowAction,
  flowCandidates,
  formatFlowReport,
  onlineInitScripts,
  serverFrameError,
  summarizeLatencies,
  stateSignature,
  withoutStalled,
  type FlowButton,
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

describe("flowCandidates", () => {
  const button = (name: string, overrides: Partial<FlowButton> = {}): FlowButton => ({
    name,
    inDecision: false,
    ...overrides,
  });

  it("keeps the game actions the flow harness drives", () => {
    const candidates = flowCandidates(
      [
        button("Select Gust, spell, cost 1, ready, Reaction, playable"),
        button("Auto pay for Gust"),
        button("Confirm play"),
        button("Play here: Your Base"),
        button("Move here: Void Gate"),
        button("End Turn"),
        button("Pass"),
        button("Resolve"),
        button("Choose Chaos Rune, exhausted"),
        button("View Gust", { inDecision: true }),
        button("Gust", { inDecision: true }),
        button("Confirm", { inDecision: true }),
      ],
      "p1",
    );
    expect(candidates.map((candidate) => candidate.name)).toEqual([
      "Select Gust, spell, cost 1, ready, Reaction, playable",
      "Auto pay for Gust",
      "Confirm play",
      "Play here: Your Base",
      "Move here: Void Gate",
      "End Turn",
      "Pass",
      "Resolve",
      "Choose Chaos Rune, exhausted",
      "View Gust",
      "Gust",
      "Confirm",
    ]);
    expect(candidates.every((candidate) => candidate.role === "p1")).toBe(true);
  });

  it("drops board chrome and invite/copy controls even outside the decision", () => {
    const chrome = [
      "Menu",
      "Help",
      "Log",
      "Setup",
      "Concede",
      "Leave",
      "Minimize",
      "Show decision",
      "Close",
      "Close setup",
      "Close log",
      "Cancel",
      "Cancel play",
      "Copy log",
      "Copy invite",
      "Copy room link",
      "Copy watch link",
      "Invite",
      "Switch seat",
      "Undo",
      "Redo",
      "Share",
    ].map((name) => button(name));
    expect(flowCandidates(chrome, "p2")).toEqual([]);
  });

  it("never treats decision sheet controls (Setup/Minimize) as game decisions", () => {
    const candidates = flowCandidates(
      [
        button("Setup", { inDecision: true, inDecisionChrome: true }),
        button("Minimize", { inDecision: true, inDecisionChrome: true }),
        button("Confirm", { inDecision: true }),
      ],
      "p2",
    );
    expect(candidates.map((candidate) => candidate.name)).toEqual(["Confirm"]);
  });

  it("drops buttons inside a foreign dialog such as the Setup drawer", () => {
    const candidates = flowCandidates(
      [
        button("Close setup", { inDialog: true }),
        button("Restart", { inDialog: true, inDecision: true }),
        button("Keep hand"),
      ],
      "p1",
    );
    expect(candidates).toEqual([]);
  });

  it("skips disabled and aria-pressed buttons so toggles are not undone", () => {
    const candidates = flowCandidates(
      [
        button("Select Gust, spell, cost 1, ready, Reaction, playable", { disabled: true }),
        button("Select Mystic Poro, unit, cost 2, 2 Might, ready, Vision, playable", {
          pressed: true,
        }),
        button("Mode 1", { inDecision: true, pressed: true }),
        button("Mode 2", { inDecision: true }),
      ],
      "p1",
    );
    expect(candidates.map((candidate) => candidate.name)).toEqual(["Mode 2"]);
  });

  it("skips Auto pay for the card that is already selected, leaving Confirm play", () => {
    const reproduced = flowCandidates(
      [
        button("Select Gust, spell, cost 1, ready, Reaction, playable", { pressed: true }),
        button("Auto pay for Gust"),
        button("Confirm play"),
        button("Select Annie - Fiery, unit, cost 5, 4 Might, ready, unplayable", {
          disabled: true,
        }),
      ],
      "p1",
    );
    expect(reproduced.map((candidate) => candidate.name)).toEqual(["Confirm play"]);
    const unselected = flowCandidates(
      [
        button("Select Gust, spell, cost 1, ready, Reaction, playable"),
        button("Auto pay for Gust"),
        button("Confirm play"),
      ],
      "p1",
    );
    expect(unselected.map((candidate) => candidate.name)).toContain("Auto pay for Gust");
  });

  it("avoids an action that already stalled without hiding other candidates", () => {
    const candidates = flowCandidates([button("Auto pay for Gust"), button("Confirm play")], "p1");
    const available = withoutStalled(candidates, new Set(["p1|Auto pay for Gust"]));
    expect(available.map((candidate) => candidate.name)).toEqual(["Confirm play"]);
  });
});

describe("serverFrameError", () => {
  it("ignores a stale_seq rejection because the client retries simultaneous setup intents", () => {
    expect(
      serverFrameError({
        type: "rejected",
        v: 1,
        intentId: "m-1",
        code: "stale_seq",
        message: "Expected seq 3, but the game is at 4",
        seq: 4,
      }),
    ).toBeNull();
  });

  it("reports every other rejection and transport error as a fatal ws error", () => {
    expect(
      serverFrameError({
        type: "rejected",
        v: 1,
        intentId: "m-2",
        code: "storage_error",
        message: "The match could not be saved",
        seq: 4,
      }),
    ).toBe("ws rejected: storage_error The match could not be saved seq=4");
    expect(
      serverFrameError({
        type: "rejected",
        v: 1,
        intentId: "m-3",
        code: "seat_mismatch",
        message: "Intent seat p1 does not match seat p2",
        seq: 5,
      }),
    ).toBe("ws rejected: seat_mismatch Intent seat p1 does not match seat p2 seq=5");
    expect(
      serverFrameError({
        type: "error",
        v: 1,
        code: "unauthorized",
        message: "Join or resume a room first",
      }),
    ).toBe("ws error: unauthorized Join or resume a room first seq=");
  });

  it("ignores frames that are not errors", () => {
    expect(serverFrameError({ type: "state", seq: 4 })).toBeNull();
    expect(serverFrameError({ type: "pong", nonce: 1 })).toBeNull();
    expect(serverFrameError(null)).toBeNull();
    expect(serverFrameError("not json")).toBeNull();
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

describe("onlineInitScripts (#1238)", () => {
  it("returns plain strings so tsx/esbuild never serializes __name into the browser", () => {
    const scripts = onlineInitScripts("ws://127.0.0.1:3001/ws");
    expect(scripts).toHaveLength(3);
    for (const script of scripts) {
      expect(typeof script).toBe("string");
      expect(script).not.toContain("__name");
    }
    expect(scripts[0]).toContain('"ws://127.0.0.1:3001/ws"');
    expect(scripts[1]).toContain("match-found-enter");
    expect(scripts[1]).toContain("setInterval");
  });

  it("keeps the harness on single games, so it can be watched and it ends (#1488)", () => {
    const script = onlineInitScripts("ws://127.0.0.1:3001/ws")[2]!;
    const stored = new Map<string, string>();
    const localStorage = {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
    };
    new Function("window", script)({ localStorage });
    expect(stored.get("riftbound.play.format")).toBe("bo1");
  });
});
