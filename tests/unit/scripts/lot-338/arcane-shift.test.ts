import { describe, expect, it } from "vitest";
import { def, defsOf, driveWith, free, makeGame, namedIn, placeAt, rejectionOf } from "./helpers";

const spell = free("Arcane Shift");
const poro = def("Daring Poro");
const sergeant = def("Vanguard Sergeant");
const defs = defsOf(spell, poro, sergeant);

describe("Arcane Shift: banish a friendly unit and its owner plays it ignoring its cost; deal 3 to an enemy unit at a battlefield; banish this", () => {
  it("replays the friendly unit, damages the enemy unit and banishes itself", () => {
    const game = makeGame(
      { p1: { hand: [spell.id], base: [poro.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [friend] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(spell.id);
    driveWith(game, (decision) => {
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", poro.id)).not.toContain(friend);
    expect(namedIn(game, "p1", "banishment", poro.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "banishment", spell.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", spell.id)).toHaveLength(0);
    expect(game.state.cards[enemy!]!.damage).toBe(3);
  });

  it("the owner (not the controller) plays a stolen unit, into their own Base", () => {
    const game = makeGame(
      { p1: { hand: [spell.id], base: [poro.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [friend] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[friend!]!.owner = "p2";
      draft.cards[friend!]!.controller = "p1";
    });
    placeAt(game, 0, "p2", [enemy!]);
    game.play(spell.id);
    driveWith(game, (decision) => {
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    const [played] = namedIn(game, "p2", "base", poro.id);
    expect(played).toBeDefined();
    expect(game.state.cards[played!]).toMatchObject({ owner: "p2", controller: "p2" });
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(0);
  });

  it("rejects the play with no enemy unit at a battlefield", () => {
    const game = makeGame(
      { p1: { hand: [spell.id], base: [poro.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    expect(rejectionOf(() => game.play(spell.id)).code).toBe("no_legal_targets");
  });
});
