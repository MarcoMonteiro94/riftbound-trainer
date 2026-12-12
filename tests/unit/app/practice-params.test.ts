import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { createScenarioController } from "@/lib/sim/client";
import {
  MAX_SEED,
  createPracticeController,
  parsePracticeParams,
  randomSeed,
} from "@/app/practice/practice-params";

const params = (query: string) => parsePracticeParams(new URLSearchParams(query));

describe("parsePracticeParams", () => {
  it("reads ?seed= as a match seed", () => {
    expect(params("seed=1")).toEqual({ kind: "seed", seed: 1 });
    expect(params(`seed=${MAX_SEED}`)).toEqual({ kind: "seed", seed: MAX_SEED });
  });

  it("asks for a seed when there is none", () => {
    expect(params("")).toEqual({ kind: "missing-seed" });
    expect(params("seed=")).toEqual({ kind: "missing-seed" });
  });

  it.each(["abc", "-1", "1.5", "1e3", " 2", String(MAX_SEED + 1)])(
    "rejects the seed %j",
    (seed) => {
      const setup = params(`seed=${encodeURIComponent(seed)}`);
      expect(setup.kind).toBe("invalid");
    },
  );

  it("reads ?scenario= and lets it win over ?seed= (a scenario has its own seed)", () => {
    expect(params("scenario=main-phase")).toEqual({ kind: "scenario", id: "main-phase" });
    expect(params("scenario=opening&seed=3")).toEqual({ kind: "scenario", id: "opening" });
  });

  it("rejects an unknown scenario", () => {
    const setup = params("scenario=nope");
    expect(setup).toMatchObject({ kind: "invalid" });
    if (setup.kind === "invalid") expect(setup.reason).toContain("nope");
  });
});

describe("createPracticeController", () => {
  it("the same seed gives the same match", () => {
    const a = createPracticeController({ kind: "seed", seed: 1 });
    const b = createPracticeController({ kind: "seed", seed: 1 });
    expect(hashState(a.getState())).toBe(hashState(b.getState()));
    expect(a.viewer).toBe("p1");
    expect(a.getState().battlefields.length).toBeGreaterThan(0);
  });

  it("different seeds give different matches", () => {
    const a = createPracticeController({ kind: "seed", seed: 1 });
    const b = createPracticeController({ kind: "seed", seed: 2 });
    expect(hashState(a.getState())).not.toBe(hashState(b.getState()));
  });

  it("a scenario loads its prefix, like createScenarioController", () => {
    const controller = createPracticeController({ kind: "scenario", id: "opponent-turn" });
    const reference = createScenarioController("opponent-turn");
    expect(controller.getState().seq).toBe(reference.getState().seq);
    expect(controller.getState().seq).toBeGreaterThan(0);
    expect(hashState(controller.getState())).toBe(hashState(reference.getState()));
  });
});

describe("randomSeed", () => {
  it("maps the random source onto 0..MAX_SEED", () => {
    expect(randomSeed(() => 0)).toBe(0);
    expect(randomSeed(() => 0.999999999999)).toBe(MAX_SEED);
    const seed = randomSeed();
    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThanOrEqual(MAX_SEED);
  });
});
