import { describe, expect, it } from "vitest";

import type { Step } from "@/lib/sim/engine";
import {
  buildScriptMap,
  cardScriptSchema,
  validateScript,
  type CardScript,
} from "@/lib/sim/scripts";

import { fakeAction, fullScript, leaf } from "./fixtures";

const triggered = (effect: Step, id = "t"): CardScript => ({
  name: "Fake",
  abilities: [{ id, kind: "triggered", trigger: { event: "unitMoved" }, effect }],
});

const seq = (...steps: Step[]): Step => ({ kind: "sequence", steps });

describe("validateScript", () => {
  it("accepts the full script", () => {
    expect(validateScript(cardScriptSchema.parse(fullScript))).toEqual([]);
  });

  it('rejects { bound: "x" } before the step that binds "x" and accepts it after', () => {
    const read: Step = { kind: "repeat", times: { bound: "x" }, step: leaf("l") };
    const bind = fakeAction({ bind: "x" });

    const before = validateScript(triggered(seq(read, bind)));
    expect(before).toEqual([
      { path: "abilities.0.effect.steps.0.times", message: '"x" is used before it is bound' },
    ]);
    expect(validateScript(triggered(seq(bind, read)))).toEqual([]);
  });

  it("checks a spell's effect (359.3.d) like an ability's", () => {
    const read: Step = { kind: "repeat", times: { bound: "x" }, step: leaf("l") };
    const spell = (effect: Step): CardScript => ({ name: "Fake Spell", abilities: [], effect });
    const printed = (fullScript.abilities[3] as { effect: Step }).effect;
    expect(cardScriptSchema.parse(spell(printed)).effect).toEqual(printed);
    expect(
      cardScriptSchema.safeParse({ ...spell(printed), effect: { kind: "nope" } }).success,
    ).toBe(false);
    expect(validateScript(spell(seq(fakeAction({ bind: "x" }), read)))).toEqual([]);
    expect(validateScript(spell(seq(read, fakeAction({ bind: "x" }))))).toEqual([
      { path: "effect.steps.0.times", message: '"x" is used before it is bound' },
    ]);
  });

  it("checks reads inside action steps, before their own bind", () => {
    expect(validateScript(triggered(fakeAction({ bind: "x", from: { bound: "x" } })))).toHaveLength(
      1,
    );
    expect(
      validateScript(
        triggered(seq(fakeAction({ bind: "x" }), fakeAction({ from: { in: { bound: "x" } } }))),
      ),
    ).toEqual([]);
  });

  it("keeps a branch's bindings inside it, except for the ifYouDid after a may", () => {
    const inBranch = seq(
      { kind: "if", condition: { kind: "turn", whose: "yours" }, then: fakeAction({ bind: "x" }) },
      fakeAction({ from: { bound: "x" } }),
    );
    expect(validateScript(triggered(inBranch))).toHaveLength(1);

    const ifYouDid = seq(
      { kind: "may", step: fakeAction({ bind: "x" }) },
      { kind: "ifYouDid", then: fakeAction({ from: { bound: "x" } }) },
    );
    expect(validateScript(triggered(ifYouDid))).toEqual([]);
  });

  it("passes a nested sequence's bindings on to the steps after it", () => {
    const nested = seq(seq(fakeAction({ bind: "x" })), fakeAction({ from: { bound: "x" } }));
    expect(validateScript(triggered(nested))).toEqual([]);
  });

  it("binds what a payAny cost paid", () => {
    const payX: Step = {
      kind: "payToDo",
      cost: { payAny: { of: "energy", bind: "paid" } },
      step: { kind: "repeat", times: { bound: "paid" }, step: leaf("l") },
    };
    expect(validateScript(triggered(payX))).toEqual([]);
  });

  it("parses an activated ability's alternative Base Costs and use condition (204.1.b, 377.2.b)", () => {
    const script: CardScript = {
      name: "Fake Empower",
      abilities: [
        {
          id: "a",
          kind: "activated",
          cost: { energy: 1 },
          alternativeCosts: [{ power: ["C"] }],
          condition: { kind: "source", filter: { location: "battlefield" } },
          effect: leaf("l"),
        },
      ],
    };
    expect(validateScript(cardScriptSchema.parse(script))).toEqual([]);
    const emptyAlternatives = {
      ...script,
      abilities: [{ ...script.abilities[0], alternativeCosts: [] }],
    };
    expect(cardScriptSchema.safeParse(emptyAlternatives).success).toBe(false);
  });

  it("rejects an alternative Base Cost that binds (the effect is checked against `cost`)", () => {
    const script: CardScript = {
      name: "Fake",
      abilities: [
        {
          id: "a",
          kind: "activated",
          cost: {},
          alternativeCosts: [{ payAny: { of: "energy", bind: "x" } }],
          effect: leaf("l"),
        },
      ],
    };
    expect(validateScript(script)).toEqual([
      { path: "abilities.0.alternativeCosts.0.payAny", message: "an alternative cost cannot bind" },
    ]);
  });

  it("only allows doThis inside an effect", () => {
    const doThis: Step = { kind: "doThis", step: leaf("l") };
    expect(validateScript(triggered(doThis))).toEqual([]);
    const replacement: CardScript = {
      name: "Fake",
      abilities: [
        {
          id: "r",
          kind: "replacement",
          event: "kill",
          filter: {},
          mode: "instead",
          replaceWith: [doThis],
        },
      ],
    };
    expect(validateScript(replacement)).toEqual([
      { path: "abilities.0.replaceWith.0", message: "doThis is only allowed inside an effect" },
    ]);
  });

  it("requires ifYouDid to follow a may or payToDo", () => {
    const issues = validateScript(triggered(seq(leaf("a"), { kind: "ifYouDid", then: leaf("b") })));
    expect(issues.map((i) => i.path)).toEqual(["abilities.0.effect.steps.1"]);
  });

  it("rejects duplicate ability ids on the card, nested ones included", () => {
    const issues = validateScript(triggered(leaf("t"), "t"));
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain('ability id "t"');
  });

  it("rejects choosing more modes than there are", () => {
    const issues = validateScript(
      triggered({ kind: "chooseMode", count: 3, modes: [leaf("a"), leaf("b")] }),
    );
    expect(issues.map((i) => i.path)).toEqual(["abilities.0.effect.count"]);
  });
});

describe("buildScriptMap", () => {
  it("builds a map keyed by card name", () => {
    const map = buildScriptMap([fullScript, { name: "Vanilla", abilities: [] }]);
    expect(Object.keys(map)).toEqual(["Test Card", "Vanilla"]);
  });

  it("throws on two scripts with the same name, citing it", () => {
    expect(() => buildScriptMap([fullScript, fullScript])).toThrow(/duplicate.*"Test Card"/);
  });

  it("rejects names with surrounding whitespace instead of merging them", () => {
    expect(() =>
      buildScriptMap([
        { name: "Foo", abilities: [] },
        { name: " Foo", abilities: [] },
      ]),
    ).toThrow(/no surrounding whitespace/);
  });

  it("reports a module without a name by its index", () => {
    expect(() => buildScriptMap([{ abilities: [] }])).toThrow("module #0: missing card name");
  });

  it("lists the path of every error of an invalid script", () => {
    const broken = {
      name: "Broken",
      abilities: [
        { id: "a", kind: "passive", effects: [], bogus: true },
        {
          id: "b",
          kind: "triggered",
          trigger: { event: "unitMoved" },
          effect: { kind: "repeat", times: -1, step: leaf("c") },
        },
      ],
    };
    let message = "";
    try {
      buildScriptMap([broken]);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("Broken.abilities.0.effects");
    expect(message).toContain("Broken.abilities.0");
    expect(message).toContain("bogus");
    expect(message).toContain("Broken.abilities.1.effect.times");
  });

  it("reports semantic issues with their path", () => {
    const script = triggered(seq({ kind: "repeat", times: { bound: "x" }, step: leaf("l") }));
    expect(() => buildScriptMap([script])).toThrow(
      'Fake.abilities.0.effect.steps.0.times: "x" is used before it is bound',
    );
  });
});
