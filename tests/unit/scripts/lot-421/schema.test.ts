import { describe, expect, it } from "vitest";
import { cardScriptSchema, stepSchema, validateScript } from "@/lib/sim/scripts";

const accepts = (step: unknown) => stepSchema.safeParse(step).success;

describe("#421 DSL gaps: token location from the movement event", () => {
  it("accepts eventLocation from/to on playToken and createToken", () => {
    for (const kind of ["playToken", "createToken"]) {
      for (const eventLocation of ["from", "to"]) {
        expect(
          accepts({
            kind,
            token: "Sprite",
            count: 1,
            location: { eventLocation },
          }),
        ).toBe(true);
      }
    }
  });

  it("rejects an unknown eventLocation and extra fields", () => {
    expect(
      accepts({
        kind: "playToken",
        token: "Sprite",
        count: 1,
        location: { eventLocation: "side" },
      }),
    ).toBe(false);
    expect(
      accepts({
        kind: "playToken",
        token: "Sprite",
        count: 1,
        location: { eventLocation: "from", extra: true },
      }),
    ).toBe(false);
  });
});

describe("#421 DSL gaps: suppressing keyword triggers", () => {
  const script = (op: object, affects: object = { player: "you" }, extra: object = {}) =>
    cardScriptSchema.parse({
      name: "Suppressor Test",
      abilities: [
        {
          id: "suppress",
          kind: "passive",
          effects: [{ affects, op, duration: "whileSourceOnBoard" }],
        },
      ],
      ...extra,
    });

  it("accepts suppressTrigger with a keyword and at here, and with neither", () => {
    expect(() =>
      script({ kind: "suppressTrigger", keyword: "temporary", at: "here" }),
    ).not.toThrow();
    expect(() => script({ kind: "suppressTrigger" })).not.toThrow();
    expect(() => script({ kind: "suppressTrigger", keyword: "deploy" })).not.toThrow();
  });

  it("rejects an unknown keyword or location", () => {
    expect(() => script({ kind: "suppressTrigger", keyword: "explode" })).toThrow();
    expect(() => script({ kind: "suppressTrigger", at: "there" })).toThrow();
    expect(() => script({ kind: "suppressTrigger", extra: true })).toThrow();
  });

  it("requires suppressTrigger to affect a player", () => {
    const invalid = script({ kind: "suppressTrigger" }, { type: "unit", controller: "friendly" });
    expect(validateScript(invalid)).toContainEqual(
      expect.objectContaining({ message: "suppressTrigger must affect a player" }),
    );
    expect(validateScript(script({ kind: "suppressTrigger" }))).toEqual([]);
  });
});
