import { describe, expect, it } from "vitest";
import {
  classifyButton,
  createRng,
  matchKnown,
  pickAction,
  RAW_TEXT,
  shrink,
  type Candidate,
} from "../../../scripts/play/property";

describe("createRng", () => {
  it("repeats the same sequence for the same seed and differs between seeds", () => {
    const a = createRng(42);
    const b = createRng(42);
    const seqA = [a(), a(), a(), a()];
    expect([b(), b(), b(), b()]).toEqual(seqA);
    expect(seqA.every((n) => n >= 0 && n < 1)).toBe(true);
    expect(createRng(43)()).not.toBe(seqA[0]);
  });
});

describe("classifyButton", () => {
  it("separates actions from chrome the player never clicks in a random match", () => {
    expect(classifyButton("End Turn", false)).toBe("chain");
    expect(classifyButton("Pass Focus", false)).toBe("chain");
    expect(classifyButton("Select Gust, spell, cost 1, ready, playable", false)).toBe("hand");
    expect(classifyButton("Select Block, spell, cost 2, ready, unplayable", false)).toBeNull();
    expect(classifyButton("Confirm play", false)).toBe("confirm");
    expect(classifyButton("Move here: Altar to Unity", false)).toBe("move");
    expect(classifyButton("Concede", false)).toBeNull();
    expect(classifyButton("Undo", false)).toBeNull();
    expect(classifyButton("Anything", true)).toBe("decision");
    expect(classifyButton("Close", true)).toBeNull();
  });
});

describe("pickAction", () => {
  const list: Candidate[] = [
    { name: "End Turn", kind: "chain" },
    { name: "Select A, playable", kind: "hand" },
  ];
  it("is deterministic for one seed", () => {
    const run = (seed: number) => {
      const rng = createRng(seed);
      return Array.from({ length: 20 }, () => pickAction(list, "random", rng, [])?.name);
    };
    expect(run(5)).toEqual(run(5));
  });
  it("returns null with nothing to click", () => {
    expect(pickAction([], "random", createRng(1), [])).toBeNull();
  });
  it("greedy passes the turn only when nothing else is left", () => {
    const rng = createRng(1);
    expect(pickAction(list, "greedy", rng, [])?.name).toBe("Select A, playable");
    expect(pickAction([list[0]!], "greedy", rng, [])?.name).toBe("End Turn");
  });
  it("greedy stops repeating the same click and falls back to the chain action", () => {
    const rng = createRng(1);
    const recent = ["Select A, playable", "Select A, playable"];
    expect(pickAction(list, "greedy", rng, recent)?.name).toBe("End Turn");
  });
});

describe("shrink", () => {
  it("keeps only the actions the failure needs, in order", async () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const fails = async (c: readonly number[]) => c.includes(3) && c.includes(8);
    expect(await shrink(items, fails, 100)).toEqual([3, 8]);
  });
  it("stops at the budget and still returns a failing sequence", async () => {
    const items = Array.from({ length: 30 }, (_, i) => i);
    let calls = 0;
    const fails = async (c: readonly number[]) => {
      calls++;
      return c.includes(10);
    };
    const out = await shrink(items, fails, 5);
    expect(calls).toBeLessThanOrEqual(5);
    expect(out).toContain(10);
  });
  it("returns the input when nothing can be removed", async () => {
    expect(await shrink([1, 2], async (c) => c.length === 2, 10)).toEqual([1, 2]);
  });
  it("stops at the wall-clock limit and keeps a failing sequence", async () => {
    let clock = 0;
    let calls = 0;
    const items = Array.from({ length: 30 }, (_, i) => i);
    const out = await shrink(
      items,
      async (candidate, deadline) => {
        calls++;
        expect(deadline).toBe(250);
        clock += 100;
        return candidate.includes(10);
      },
      { budget: 100, timeMs: 250, now: () => clock },
    );
    expect(calls).toBeLessThanOrEqual(3);
    expect(out).toContain(10);
  });
  it("does not call fails after the time is already up", async () => {
    let calls = 0;
    const out = await shrink(
      [1, 2, 3],
      async () => {
        calls++;
        return true;
      },
      { budget: 10, timeMs: 0, now: () => 5 },
    );
    expect(calls).toBe(0);
    expect(out).toEqual([1, 2, 3]);
  });
});

describe("RAW_TEXT and matchKnown", () => {
  it("flags raw template leftovers and not ordinary text", () => {
    for (const bad of ["Bot played undefined", "NaN Might", "[object Object]", ":rb_might: +1"]) {
      expect(RAW_TEXT.test(bad), bad).toBe(true);
    }
    for (const good of ["Bot played Gust", "Annie - Fiery enters", "3 Might"]) {
      expect(RAW_TEXT.test(good), good).toBe(false);
    }
  });
  it("matches a known violation by kind and detail", () => {
    const known = [{ kind: "covered", detail: /Facedown/, issue: 771 }];
    expect(matchKnown({ kind: "covered", detail: "Facedown card" }, known)?.issue).toBe(771);
    expect(matchKnown({ kind: "covered", detail: "Base" }, known)).toBeUndefined();
    expect(matchKnown({ kind: "scroll", detail: "Facedown" }, known)).toBeUndefined();
  });
});
