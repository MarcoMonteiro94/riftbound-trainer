import { describe, expect, it } from "vitest";

import { KEYWORD_IDS } from "@/lib/sim/engine";
import { cardScriptSchema, keywordIdSchema, keywordInstanceSchema } from "@/lib/sim/scripts";

import { fullScript } from "./fixtures";

const clone = <T>(value: T): T => structuredClone(value);

describe("cardScriptSchema", () => {
  it("accepts the 4 printed structures and a step that creates a Delayed Ability", () => {
    const parsed = cardScriptSchema.parse(fullScript);
    expect(parsed.abilities.map((a) => a.kind)).toEqual([
      "passive",
      "replacement",
      "activated",
      "triggered",
    ]);
    const pump = parsed.abilities[2];
    expect(pump?.kind === "activated" && pump.effect.kind === "chooseMode").toBe(true);
    expect(JSON.stringify(parsed)).toContain('"createDelayed"');
  });

  /** Paths into `fullScript` (each object along the way is strict). */
  const nested: readonly (readonly (string | number)[])[] = [
    [],
    ["keywords", 0],
    ["keywords", 1, "ability"],
    ["keywords", 1, "ability", "effects", 0],
    ["keywords", 1, "ability", "effects", 0, "op"],
    ["keywords", 2, "value"],
    ["abilities", 0],
    ["abilities", 0, "condition"],
    ["abilities", 0, "condition", "conditions", 1],
    ["abilities", 0, "condition", "conditions", 1, "filter"],
    ["abilities", 0, "condition", "conditions", 1, "filter", "might"],
    ["abilities", 0, "condition", "conditions", 1, "compare"],
    ["abilities", 0, "effects", 1, "op"],
    ["abilities", 0, "effects", 0],
    ["abilities", 0, "effects", 0, "affects"],
    ["abilities", 0, "effects", 0, "op"],
    ["abilities", 0, "effects", 0, "op", "keyword"],
    ["abilities", 1, "limit"],
    ["abilities", 1, "filter"],
    ["abilities", 1, "replaceWith", 0],
    ["abilities", 1, "replaceWith", 0, "delayed"],
    ["abilities", 2, "cost"],
    ["abilities", 2, "cost", "discard"],
    ["abilities", 2, "cost", "discard", "filter"],
    ["abilities", 2, "cost", "payAny"],
    ["abilities", 2, "effect", "modes", 0, "times"],
    ["abilities", 2, "effect", "modes", 1, "times"],
    ["abilities", 2, "keywords", 0],
    ["abilities", 2, "effect"],
    ["abilities", 2, "effect", "modes", 0],
    ["abilities", 2, "effect", "modes", 0, "step"],
    ["abilities", 2, "effect", "modes", 2, "delayed"],
    ["abilities", 2, "effect", "modes", 2, "delayed", "window"],
    ["abilities", 2, "effect", "modes", 2, "delayed", "ability"],
    ["abilities", 2, "effect", "modes", 2, "delayed", "ability", "effects", 0],
    ["abilities", 2, "effect", "modes", 2, "delayed", "ability", "effects", 0, "affects"],
    ["abilities", 3, "trigger"],
    ["abilities", 3, "effect", "steps", 0],
    ["abilities", 3, "effect", "steps", 1],
  ];

  it.each(nested.map((path) => [path.join(".") || "(root)", path] as const))(
    "rejects an unknown key at %s",
    (_label, path) => {
      const script = clone(fullScript) as Record<string | number, unknown>;
      let node: Record<string | number, unknown> = script;
      for (const key of path) node = node[key] as Record<string | number, unknown>;
      node.bogus = 1;
      const result = cardScriptSchema.safeParse(script);
      expect(result.success).toBe(false);
      const issue = result.error?.issues.find((i) => JSON.stringify(i).includes("bogus"));
      expect(issue, JSON.stringify(result.error?.issues)).toBeDefined();
    },
  );

  it("rejects an unknown step kind", () => {
    const script = clone(fullScript);
    (script.abilities[3] as { effect: unknown }).effect = { kind: "draw", count: 1 };
    expect(cardScriptSchema.safeParse(script).success).toBe(false);
  });
});

describe("keywords", () => {
  it("lists the 28 keywords of 805–832", () => {
    expect(KEYWORD_IDS).toHaveLength(28);
    expect(new Set(KEYWORD_IDS).size).toBe(28);
    expect(KEYWORD_IDS[0]).toBe("accelerate");
    expect(KEYWORD_IDS[27]).toBe("showOff");
  });

  it("rejects an unknown keyword", () => {
    expect(keywordIdSchema.safeParse("flying").success).toBe(false);
    expect(keywordInstanceSchema.safeParse({ id: "flying" }).success).toBe(false);
    const script = clone(fullScript);
    script.keywords = [{ id: "flying", value: 1 }];
    expect(cardScriptSchema.safeParse(script).success).toBe(false);
  });

  it("a summing keyword takes a number, not a cost", () => {
    expect(keywordInstanceSchema.safeParse({ id: "assault", value: 2 }).success).toBe(true);
    expect(keywordInstanceSchema.safeParse({ id: "hunt" }).success).toBe(true);
    expect(keywordInstanceSchema.safeParse({ id: "shield", value: { energy: 1 } }).success).toBe(
      false,
    );
    expect(keywordInstanceSchema.safeParse({ id: "equip", value: { energy: 1 } }).success).toBe(
      true,
    );
  });

  it("accepts a Dependent Keyword with its ability (727)", () => {
    const legion = {
      id: "legion",
      ability: {
        id: "legionDiscount",
        kind: "passive",
        effects: [
          { affects: "self", op: { kind: "modifyCost", energy: -2 }, duration: "permanent" },
        ],
      },
    };
    expect(keywordInstanceSchema.safeParse(legion).success).toBe(true);
  });
});

describe("Replacement Ability and Skip schemas", () => {
  const replacement = {
    id: "enterReady",
    kind: "replacement",
    event: "enterBoard",
    filter: { self: true },
    replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    mode: "as",
  };

  it("validates event edits only on as entrance replacements", () => {
    const parses = (ability: unknown) =>
      cardScriptSchema.safeParse({ name: "Test Replacement", abilities: [ability] }).success;
    expect(parses(replacement)).toBe(true);
    expect(parses({ ...replacement, event: "unitKilled" })).toBe(false);
    expect(parses({ ...replacement, mode: "instead" })).toBe(false);
    expect(parses({ ...replacement, replaceWith: "skip" })).toBe(false);
  });
});
