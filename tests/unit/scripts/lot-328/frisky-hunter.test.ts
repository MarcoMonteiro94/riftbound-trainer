import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

const hunter = free("Frisky Hunter");
const poro = free("Daring Poro");
const defs = defsOf(hunter, poro);
const providers = DEFAULT_RULES.effectProviders;

describe("Frisky Hunter: When you play me, play a 1 Might Bird unit token with [Deflect] here.", () => {
  it("is registered with the play trigger and Bird token with Deflect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Frisky Hunter")).toBe(true);
    expect(CARD_SCRIPTS["Frisky Hunter"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "playToken",
        token: "Bird",
        count: 1,
        location: "here",
        keywords: [{ id: "deflect" }],
      },
    });
  });

  it("plays a 1 Might Bird token with Deflect at its base", () => {
    const game = makeGame({ p1: { hand: [hunter.id] } }, defs);
    game.play(hunter.id);
    resolveAll(game);
    const [bird] = namedIn(game, "p1", "base", "token:Bird");
    expect(bird).toBeDefined();
    expect(game.state.cards[bird!]).toMatchObject({ token: true, controller: "p1" });
    expect(getMight(game.state, game.defs, bird!, providers)).toBe(1);
    expect(keywordsOf(game.state, game.defs, bird!, providers)).toContainEqual({
      id: "deflect",
      value: 1,
    });
  });

  it("plays the token at the battlefield where it was played", () => {
    const game = makeGame({ p1: { hand: [hunter.id], base: [poro.id] } }, defs);
    const [ally] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [ally!]);
    game.play(hunter.id, {
      location: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    const [bird] = namedIn(game, "p1", "base", "token:Bird");
    expect(bird).toBeUndefined();
    const tokens = game.state.battlefields[0]!.units.filter(
      (id) => game.state.cards[id]!.defId === "token:Bird",
    );
    expect(tokens).toHaveLength(1);
  });
});
