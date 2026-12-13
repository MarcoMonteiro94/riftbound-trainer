import { describe, expect, it } from "vitest";

import type { Step } from "@/lib/sim/engine";
import { stepSchema, validateScript, type CardScript } from "@/lib/sim/scripts";

import { leaf } from "./fixtures";

const accepts = (step: unknown) => stepSchema.safeParse(step).success;

const triggered = (effect: Step): CardScript => ({
  name: "Fake",
  abilities: [{ id: "t", kind: "triggered", trigger: { event: "unitMoved" }, effect }],
});

const replacement = (instead: Step): CardScript => ({
  name: "Fake",
  abilities: [
    {
      id: "r",
      kind: "replacement",
      event: "kill",
      filter: {},
      mode: "instead",
      replaceWith: [instead],
    },
  ],
});

describe("doThis schema (388.1, 388.1.a, 388.4)", () => {
  it("accepts times and may", () => {
    expect(accepts({ kind: "doThis", step: leaf("a") })).toBe(true);
    expect(accepts({ kind: "doThis", times: 2, may: true, step: leaf("a") })).toBe(true);
  });

  it("rejects a non-positive times and a false may", () => {
    expect(accepts({ kind: "doThis", times: 0, step: leaf("a") })).toBe(false);
    expect(accepts({ kind: "doThis", times: 1.5, step: leaf("a") })).toBe(false);
    expect(accepts({ kind: "doThis", may: false, step: leaf("a") })).toBe(false);
  });
});

describe("doModes schema (388.1.b)", () => {
  it("accepts an exact or up-to pick, and repeat", () => {
    const modes = [[leaf("a")], [leaf("b"), leaf("c")]];
    expect(accepts({ kind: "doModes", pick: 1, modes })).toBe(true);
    expect(accepts({ kind: "doModes", pick: { upTo: 2 }, modes })).toBe(true);
    expect(accepts({ kind: "doModes", pick: 2, repeat: true, modes })).toBe(true);
  });

  it("needs two modes, none empty, and a positive pick", () => {
    expect(accepts({ kind: "doModes", pick: 1, modes: [[leaf("a")]] })).toBe(false);
    expect(accepts({ kind: "doModes", pick: 1, modes: [[leaf("a")], []] })).toBe(false);
    expect(accepts({ kind: "doModes", pick: 0, modes: [[leaf("a")], [leaf("b")]] })).toBe(false);
    expect(accepts({ kind: "doModes", pick: "upTo", modes: [[leaf("a")], [leaf("b")]] })).toBe(
      false,
    );
  });
});

describe("validateScript on Reflexive Triggers", () => {
  const doModes = (pick: number, repeat?: true): Step => ({
    kind: "doModes",
    pick,
    ...(repeat ? { repeat } : {}),
    modes: [[leaf("a")], [leaf("b")]],
  });

  it("only allows doModes inside an effect", () => {
    expect(validateScript(triggered(doModes(1)))).toEqual([]);
    expect(validateScript(replacement(doModes(1)))).toEqual([
      { path: "abilities.0.replaceWith.0", message: "doModes is only allowed inside an effect" },
    ]);
  });

  it("rejects picking more modes than there are, unless a mode may repeat", () => {
    expect(validateScript(triggered(doModes(3)))).toEqual([
      { path: "abilities.0.effect.pick", message: "chooses 3 of only 2 modes" },
    ]);
    expect(validateScript(triggered(doModes(3, true)))).toEqual([]);
  });

  it("checks the bindings a mode reads, its earlier steps included", () => {
    const step: Step = {
      kind: "doModes",
      pick: 1,
      modes: [
        [
          { kind: "repeat", times: { bound: "x" }, step: leaf("a") },
          { kind: "doThis", step: leaf("b") },
        ],
        [leaf("c")],
      ],
    };
    expect(validateScript(triggered(step))).toEqual([
      { path: "abilities.0.effect.modes.0.0.times", message: '"x" is used before it is bound' },
    ]);
  });
});
