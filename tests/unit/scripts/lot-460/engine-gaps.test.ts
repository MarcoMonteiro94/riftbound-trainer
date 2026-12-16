import { describe, expect, it } from "vitest";
import { cardScriptSchema, stepSchema } from "@/lib/sim/scripts/schema";

describe("issue #460: DSL schema coverage for the new gaps", () => {
  it("accepts revealTopRune and moveLooked to the trash, rejecting unknown targets", () => {
    expect(stepSchema.safeParse({ kind: "revealTopRune", bind: "domain" }).success).toBe(true);
    expect(stepSchema.safeParse({ kind: "moveLooked", target: "self", to: "trash" }).success).toBe(
      true,
    );
    expect(
      stepSchema.safeParse({ kind: "moveLooked", target: "self", to: "discard" }).success,
    ).toBe(false);
    expect(stepSchema.safeParse({ kind: "revealTopRune", bind: "" }).success).toBe(false);
  });

  it("accepts the optional additional 'here' Location of playCardFrom only in its explicit form", () => {
    const step = (location: unknown) => ({
      kind: "playCardFrom",
      from: "mainDeck",
      location,
    });
    expect(stepSchema.safeParse(step({ kind: "here", additional: true })).success).toBe(true);
    expect(stepSchema.safeParse(step({ kind: "here", additional: false })).success).toBe(false);
    expect(stepSchema.safeParse(step({ kind: "here" })).success).toBe(false);
    expect(stepSchema.safeParse(step("here")).success).toBe(true);
  });

  it("accepts the eventPlayerIs condition and the revealFromDeck replacement", () => {
    const script = cardScriptSchema.parse({
      name: "Gap Probe",
      abilities: [
        {
          id: "lookFirst",
          kind: "replacement",
          event: "revealFromDeck",
          filter: {},
          condition: { kind: "eventPlayerIs", player: "you" },
          mode: "as",
          replaceWith: [{ kind: "look", amount: 1, bind: "first" }],
        },
        {
          id: "lookFromDeck",
          kind: "triggered",
          zone: "mainDeck",
          trigger: { event: "looked", filter: { self: true }, player: "you" },
          effect: { kind: "draw", amount: 1 },
        },
      ],
    });
    expect(script.abilities).toHaveLength(2);
    expect(
      cardScriptSchema.safeParse({
        name: "Bad Condition",
        abilities: [
          {
            id: "x",
            kind: "passive",
            conditions: [],
            effects: [],
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      cardScriptSchema.safeParse({
        name: "Bad Zone",
        abilities: [
          {
            id: "x",
            kind: "triggered",
            zone: "runeDeck",
            trigger: { event: "looked" },
            effect: { kind: "draw", amount: 1 },
          },
        ],
      }).success,
    ).toBe(false);
  });
});
