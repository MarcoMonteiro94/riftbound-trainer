import { describe, expect, it } from "vitest";
import { cardInstanceId, type IntentInput } from "@/lib/sim/engine";
import { createScenarioController } from "@/lib/sim/client";
import {
  legalLocationsFor,
  moveDestinationsFor,
  movableUnits,
  playIntentFor,
  playableCards,
} from "@/lib/sim/client/derive";

const bf1 = cardInstanceId("bf-1");
const bf2 = cardInstanceId("bf-2");

const INTENTS: IntentInput[] = [
  { type: "endTurn", seat: "p1" },
  { type: "playCard", seat: "p1", cardId: "u1", location: { kind: "base", seat: "p1" } },
  { type: "playCard", seat: "p1", cardId: "u1", location: { kind: "battlefield", id: bf1 } },
  {
    type: "playCard",
    seat: "p1",
    cardId: "u1",
    location: { kind: "battlefield", id: bf1 },
    payWith: [{ runeId: "r1", ability: "exhaust" }],
  },
  { type: "playCard", seat: "p1", cardId: "u2", location: { kind: "battlefield", id: bf2 } },
  { type: "playCard", seat: "p1", cardId: "spell" },
  { type: "activateRune", seat: "p1", runeId: "r1", ability: "exhaust" },
  {
    type: "standardMove",
    seat: "p1",
    unitIds: ["m1"],
    destination: { kind: "battlefield", id: bf1 },
  },
  {
    type: "standardMove",
    seat: "p1",
    unitIds: ["m1"],
    destination: { kind: "battlefield", id: bf2 },
  },
  { type: "standardMove", seat: "p1", unitIds: ["m2"], destination: { kind: "base", seat: "p1" } },
  {
    type: "standardMove",
    seat: "p1",
    unitIds: ["m1", "m3"],
    destination: { kind: "battlefield", id: bf2 },
  },
];

describe("UI helpers derived from the legal intents", () => {
  it("playableCards lists each card with a legal playCard once, in order", () => {
    expect(playableCards(INTENTS)).toEqual(["u1", "u2", "spell"]);
    expect(playableCards([{ type: "endTurn", seat: "p1" }])).toEqual([]);
  });

  it("legalLocationsFor returns exactly the locations of that card's legal playCards", () => {
    expect(legalLocationsFor(INTENTS, cardInstanceId("u1"))).toEqual([
      { kind: "base", seat: "p1" },
      { kind: "battlefield", id: bf1 },
    ]);
    expect(legalLocationsFor(INTENTS, cardInstanceId("u2"))).toEqual([
      { kind: "battlefield", id: bf2 },
    ]);
    // A spell is played without a location; a card with no legal play has none.
    expect(legalLocationsFor(INTENTS, cardInstanceId("spell"))).toEqual([]);
    expect(legalLocationsFor(INTENTS, cardInstanceId("nope"))).toEqual([]);
  });

  it("playIntentFor finds the legal playCard, payment included, for a card and location", () => {
    expect(playIntentFor(INTENTS, cardInstanceId("u2"), { kind: "battlefield", id: bf2 })).toBe(
      INTENTS[4],
    );
    expect(playIntentFor(INTENTS, cardInstanceId("u1"), { kind: "base", seat: "p1" })).toBe(
      INTENTS[1],
    );
    expect(playIntentFor(INTENTS, cardInstanceId("spell"))).toBe(INTENTS[5]);
    expect(playIntentFor(INTENTS, cardInstanceId("u2"), { kind: "base", seat: "p1" })).toBe(
      undefined,
    );
    expect(playIntentFor(INTENTS, cardInstanceId("u1"))).toBe(undefined);
  });

  it("movableUnits lists each unit of a legal standardMove once", () => {
    expect(movableUnits(INTENTS)).toEqual(["m1", "m2", "m3"]);
  });

  it("moveDestinationsFor lists the destinations of the unit's single-unit moves", () => {
    expect(moveDestinationsFor(INTENTS, cardInstanceId("m1"))).toEqual([
      { kind: "battlefield", id: bf1 },
      { kind: "battlefield", id: bf2 },
    ]);
    expect(moveDestinationsFor(INTENTS, cardInstanceId("m3"))).toEqual([]);
  });

  it("matches the engine's playCard intents in a real Main Phase", () => {
    const controller = createScenarioController("main-phase");
    const intents = controller.legalIntents("p1");
    const plays = intents.filter((intent) => intent.type === "playCard");
    expect(plays.length).toBeGreaterThan(0);
    for (const cardId of playableCards(intents)) {
      const expected = plays.flatMap((intent) =>
        intent.cardId === cardId && intent.location ? [intent.location] : [],
      );
      expect(legalLocationsFor(intents, cardId)).toEqual(expected);
    }
  });
});
