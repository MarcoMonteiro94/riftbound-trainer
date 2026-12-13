import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { createScenarioController } from "@/lib/sim/client";
import {
  MAX_SEED,
  createPracticeController,
  opponentOf,
  parsePracticeParams,
  type PracticeSetup,
  practiceHref,
  randomSeed,
} from "@/app/practice/practice-params";

const params = (query: string) => parsePracticeParams(new URLSearchParams(query));

describe("vs", () => {
  it("a seeded match plays the bot by default, hot-seat on request", () => {
    expect(opponentOf(params("seed=1") as PracticeSetup)).toBe("bot");
    expect(params("seed=1&vs=hotseat")).toEqual({ kind: "seed", seed: 1, vs: "hotseat" });
    expect(opponentOf(params("seed=1&vs=bot") as PracticeSetup)).toBe("bot");
  });

  it("a scenario is hot-seat unless it asks for the bot", () => {
    expect(opponentOf(params("scenario=main-phase") as PracticeSetup)).toBe("hotseat");
    expect(params("scenario=main-phase&vs=bot")).toEqual({
      kind: "scenario",
      id: "main-phase",
      vs: "bot",
    });
  });

  it("rejects an unknown opponent", () => {
    expect(params("seed=1&vs=cpu")).toMatchObject({ kind: "invalid" });
  });

  it("practiceHref leaves the default bot out and keeps hot-seat", () => {
    expect(practiceHref(3, undefined, "bot")).toBe("/practice?seed=3");
    expect(practiceHref(3, undefined, "hotseat")).toBe("/practice?seed=3&vs=hotseat");
  });
});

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

describe("decks in the query string", () => {
  it("reads ?p1= and ?p2= as each side's deck, the other keeping its default", () => {
    expect(params("seed=4&p1=b&p2=a-plus")).toEqual({
      kind: "seed",
      seed: 4,
      decks: { p1: "b", p2: "a-plus" },
    });
    expect(params("seed=4&p2=a")).toEqual({ kind: "seed", seed: 4, decks: { p1: "a", p2: "a" } });
  });

  it("rejects an unknown deck, naming the side", () => {
    const setup = params("seed=4&p2=nope");
    expect(setup).toMatchObject({ kind: "invalid" });
    if (setup.kind === "invalid") {
      expect(setup.reason).toContain("nope");
      expect(setup.reason).toContain("Player 2");
    }
  });

  it("practiceHref links back to the same setup, defaults left out", () => {
    expect(practiceHref(12)).toBe("/practice?seed=12");
    expect(practiceHref(12, { p1: "a", p2: "b" })).toBe("/practice?seed=12");
    const href = practiceHref(12, { p1: "b", p2: "a" });
    expect(href).toBe("/practice?seed=12&p1=b&p2=a");
    expect(params(href.split("?")[1]!)).toEqual({
      kind: "seed",
      seed: 12,
      decks: { p1: "b", p2: "a" },
    });
  });

  it("the chosen decks reach the match", () => {
    const controller = createPracticeController({
      kind: "seed",
      seed: 4,
      decks: { p1: "b", p2: "b" },
    });
    const state = controller.getState();
    for (const seat of ["p1", "p2"] as const) {
      for (const id of state.players[seat].hand) {
        expect(state.cards[id]!.defId.startsWith("b-")).toBe(true);
      }
    }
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
