import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, field, free, makeGame, namedIn, placeAt, resolveAll, type Game } from "./helpers";

const corina = free("Corina Veraza");
const gust = free("Gust");
const defs = defsOf(corina, gust);

const recruitsAt = (game: Game, index: 0 | 1) =>
  field(game, index).units.filter((id) => game.state.cards[id]!.defId === "token:Recruit");

describe("Corina Veraza: [Accelerate]. When I move to a battlefield, play three Recruit tokens here.", () => {
  it("is registered with Accelerate and the battlefield move trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Corina Veraza")).toBe(true);
    expect(CARD_SCRIPTS["Corina Veraza"]!.keywords).toEqual([{ id: "accelerate" }]);
    expect(CARD_SCRIPTS["Corina Veraza"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: { kind: "playToken", token: "Recruit", count: 3, location: "here" },
    });
  });

  it("may pay Accelerate to enter ready and plays three Recruit tokens here when moving to a battlefield", () => {
    const game = makeGame({ p1: { hand: [corina.id] } }, defs);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.order = 1;
    });
    game.play(corina.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", corina.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);

    const target = field(game, 0);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: target.card },
    });
    resolveAll(game);
    const tokens = recruitsAt(game, 0);
    expect(tokens).toHaveLength(3);
    for (const token of tokens) {
      expect(game.state.cards[token]).toMatchObject({
        token: true,
        exhausted: true,
        controller: "p1",
      });
      expect(game.defs[game.state.cards[token]!.defId]).toMatchObject({
        name: "Recruit",
        might: 1,
      });
    }
  });

  it("declining Accelerate enters exhausted; moving back to base plays no tokens", () => {
    const game = makeGame({ p1: { hand: [corina.id] } }, defs);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.order = 1;
    });
    game.play(corina.id);
    game.decide(false);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", corina.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.runePools.p1.power.order).toBe(1);

    game.edit((draft) => {
      draft.cards[unit!]!.exhausted = false;
    });
    placeAt(game, 0, "p1", [unit!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "base", seat: "p1" },
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "base", corina.id)).toEqual([unit]);
    expect(recruitsAt(game, 0)).toHaveLength(0);
  });
});
