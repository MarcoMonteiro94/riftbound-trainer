import { describe, expect, it } from "vitest";
import { HIDDEN_DEF_ID, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { conditionSchema } from "@/lib/sim/scripts";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll, type Game } from "./helpers";

const initiate = free("Kinkou Initiate");
const sergeant = free("Vanguard Sergeant");
const poro = free("Pouty Poro");
const soldier = free("Bandle Soldier");
const charge = free("Heroic Charge");
const filler = free("Demacian Diplomat");
const gust = free("Gust");
const experience = free("Combat Experience");
const mate = free("First Mate");
const defs = defsOf(initiate, sergeant, poro, soldier, charge, filler, gust, experience, mate);

const handSize = (game: Game, seat: "p1" | "p2") => game.state.players[seat].hand.length;

describe("Kinkou Initiate: When you play me, draw 1 if your other units have total Might 5 or more.", () => {
  it("is registered with the play trigger and the total-Might condition in the effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Kinkou Initiate")).toBe(true);
    expect(CARD_SCRIPTS["Kinkou Initiate"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "if",
        condition: {
          kind: "sumMight",
          filter: { type: "unit", controller: "friendly", self: false },
          compare: { op: "gte", value: 5 },
        },
        then: { kind: "draw", amount: 1 },
      },
    });
  });

  it("reads the total Might at resolution: a response that drops it below 5 stops the draw", () => {
    const game = makeGame(
      {
        p1: { hand: [initiate.id], base: [sergeant.id, mate.id], mainDeck: [filler.id] },
        p2: { hand: [gust.id] },
      },
      defs,
    );
    const [fieldMate] = namedIn(game, "p1", "base", mate.id);
    placeAt(game, 0, "p1", [fieldMate!]);
    const before = handSize(game, "p1");
    game.play(initiate.id);
    expect(game.state.pendingDecision).toBeNull();
    // p1 passes Priority to p2, who answers with Gust on the 2-Might First Mate (6 -> 4).
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(gust.id, { seat: "p2" });
    resolveAll(game);
    // Gust returned the only legal target (First Mate): the other units total 4 Might.
    expect(namedIn(game, "p1", "hand", mate.id)).toHaveLength(1);
    expect(handSize(game, "p1")).toBe(before);
    expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(0);
  });

  it("reads the total Might at resolution: a response that raises it to 5 draws", () => {
    const game = makeGame(
      {
        p1: { hand: [initiate.id], base: [sergeant.id], mainDeck: [filler.id] },
        p2: { hand: [experience.id] },
      },
      defs,
    );
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    const before = handSize(game, "p1");
    game.play(initiate.id);
    // p1 passes Priority to p2, who gives the 4-Might Sergeant +1 this turn.
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(experience.id, { seat: "p2" });
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    game.decide([other!]);
    resolveAll(game);
    expect(handSize(game, "p1")).toBe(before - 1 + 1);
    expect(handSize(game, "p1")).toBe(before - 1 + 1);
    expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(1);
  });

  it("draws 1 when other friendly units total Might 5 or more", () => {
    const game = makeGame(
      {
        p1: {
          hand: [initiate.id],
          base: [sergeant.id, poro.id],
          mainDeck: [filler.id],
        },
        p2: {},
      },
      defs,
    );
    const before = handSize(game, "p1");
    game.play(initiate.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", initiate.id)).toHaveLength(1);
    expect(handSize(game, "p1")).toBe(before - 1 + 1);
    expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(1);
  });

  it("does not count its own Might or enemy units", () => {
    const game = makeGame(
      {
        p1: { hand: [initiate.id], base: [poro.id], mainDeck: [filler.id] },
        p2: { base: [soldier.id] },
      },
      defs,
    );
    const before = handSize(game, "p1");
    game.play(initiate.id);
    resolveAll(game);
    expect(handSize(game, "p1")).toBe(before - 1);
    expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(0);
  });

  it("does not draw at total Might 4", () => {
    const game = makeGame(
      {
        p1: { hand: [initiate.id], base: [sergeant.id], mainDeck: [filler.id] },
        p2: {},
      },
      defs,
    );
    const before = handSize(game, "p1");
    game.play(initiate.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", initiate.id)).toHaveLength(1);
    expect(handSize(game, "p1")).toBe(before - 1);
  });

  it("reads Might through layers: +1 this turn raises total 4 to 5", () => {
    const game = makeGame(
      {
        p1: {
          hand: [charge.id, initiate.id],
          base: [sergeant.id],
          mainDeck: [filler.id],
        },
        p2: { base: [soldier.id] },
      },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", soldier.id);
    placeAt(game, 0, "p1", [mine!]);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(charge.id);
    resolveAll(game);
    const before = handSize(game, "p1");
    game.play(initiate.id);
    resolveAll(game);
    expect(handSize(game, "p1")).toBe(before - 1 + 1);
    expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(1);
  });

  it("sums matching units across Locations", () => {
    const game = makeGame(
      {
        p1: { hand: [initiate.id], base: [sergeant.id, poro.id], mainDeck: [filler.id] },
        p2: {},
      },
      defs,
    );
    const [fieldPoro] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [fieldPoro!]);
    const before = handSize(game, "p1");
    game.play(initiate.id);
    resolveAll(game);
    expect(handSize(game, "p1")).toBe(before - 1 + 1);
    expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(1);
  });

  it("has no target choice and keeps the drawn card hidden from the opponent", () => {
    const game = makeGame(
      {
        p1: { hand: [initiate.id], base: [sergeant.id, poro.id], mainDeck: [filler.id] },
        p2: {},
      },
      defs,
    );
    game.play(initiate.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    const opponent = projectState(game.state, "p2");
    const visible = opponent.players.p1.hand.filter(
      (id) => opponent.cards[id]?.defId !== HIDDEN_DEF_ID,
    );
    expect(visible).toHaveLength(0);
  });

  it("rejects malformed sumMight conditions in the DSL schema", () => {
    expect(
      conditionSchema.safeParse({
        kind: "sumMight",
        filter: { type: "unit", controller: "friendly", self: false },
        compare: { op: "gte", value: 5 },
      }).success,
    ).toBe(true);
    expect(
      conditionSchema.safeParse({ kind: "sumMight", compare: { op: "gte", value: 5 } }).success,
    ).toBe(false);
    expect(
      conditionSchema.safeParse({
        kind: "sumMight",
        filter: { type: "unit" },
        compare: { op: "atLeast", value: 5 },
      }).success,
    ).toBe(false);
  });
});
