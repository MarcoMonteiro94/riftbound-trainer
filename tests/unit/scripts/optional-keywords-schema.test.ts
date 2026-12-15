import { describe, expect, it } from "vitest";
import { keywordInstanceSchema } from "@/lib/sim/scripts";

/** Accelerate, Repeat e Show Off no schema Zod da DSL (#61). */
describe("optional additional-cost keywords in the schema", () => {
  const parse = (keyword: unknown) => keywordInstanceSchema.safeParse(keyword);

  it("accepts [Accelerate] with no value", () => {
    expect(parse({ id: "accelerate" }).success).toBe(true);
  });

  it("rejects [Accelerate] with a value: its cost is {1}[C] (805.1.b)", () => {
    expect(parse({ id: "accelerate", value: 2 }).success).toBe(false);
  });

  it("accepts [Repeat] with an Energy and Power cost", () => {
    expect(parse({ id: "repeat", value: { energy: 2 } }).success).toBe(true);
    expect(parse({ id: "repeat", value: { energy: 1, power: ["C"] } }).success).toBe(true);
  });

  it("accepts [Repeat] with an object cost such as Discard 1", () => {
    expect(parse({ id: "repeat", value: { discard: { count: 1 } } }).success).toBe(true);
    expect(parse({ id: "repeat", value: { kill: { filter: { type: "unit" } } } }).success).toBe(
      true,
    );
  });

  it("rejects [Repeat] without a cost, with a number or with a self cost", () => {
    expect(parse({ id: "repeat" }).success).toBe(false);
    expect(parse({ id: "repeat", value: 2 }).success).toBe(false);
    expect(parse({ id: "repeat", value: {} }).success).toBe(false);
    expect(parse({ id: "repeat", value: { exhaustSelf: true } }).success).toBe(false);
  });

  it("accepts [Show Off] with what it picks", () => {
    const showOff = { filter: { type: "unit" }, count: 5, distinctNames: true };
    expect(parse({ id: "showOff", showOff }).success).toBe(true);
  });

  it("rejects [Show Off] without a spec, a spec on another keyword and a zone in the filter", () => {
    const showOff = { filter: { type: "unit" }, count: 5 };
    expect(parse({ id: "showOff" }).success).toBe(false);
    expect(parse({ id: "tank", showOff }).success).toBe(false);
    expect(
      parse({ id: "showOff", showOff: { ...showOff, filter: { type: "unit", zone: "hand" } } })
        .success,
    ).toBe(false);
    expect(parse({ id: "showOff", showOff: { ...showOff, count: 0 } }).success).toBe(false);
  });
});
