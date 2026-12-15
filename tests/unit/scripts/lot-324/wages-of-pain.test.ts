import { describe, expect, it } from "vitest";
import { tokenDefinitionId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, placeAt, rejectionOf, resolveAll } from "./helpers";

const spell = free("Wages of Pain");
const unit = free("Vanguard Sergeant");
const defs = defsOf(spell, unit);
const goldId = tokenDefinitionId("Gold");

describe("Wages of Pain: [Hidden]. [Action]. Deal 3 to a unit at a battlefield. Play a Gold gear token exhausted.", () => {
  it("is registered with Hidden, Action and damage plus Gold token", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Wages of Pain")).toBe(true);
    expect(CARD_SCRIPTS["Wages of Pain"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(def("Wages of Pain").keywords).toContainEqual({ id: "action" });
    expect(CARD_SCRIPTS["Wages of Pain"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", location: "battlefield" },
          count: { exact: 1 },
          bind: "target",
        },
        { kind: "deal", target: { bound: "target" }, amount: 3 },
        { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
      ],
    });
  });

  it("deals 3 to a chosen unit at a battlefield and plays an exhausted Gold token", () => {
    const game = makeGame(
      { p1: { hand: [spell.id] }, p2: { base: [unit.id, unit.id, unit.id] } },
      defs,
    );
    const [atField, otherField, atBase] = namedIn(game, "p2", "base", unit.id);
    placeAt(game, 0, "p2", [atField!]);
    placeAt(game, 1, "p2", [otherField!]);
    game.play(spell.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([atField!, otherField!].sort());
    expect(options).not.toContain(atBase);
    game.decide([atField!]);
    resolveAll(game);
    expect(game.state.cards[atField!]!.damage).toBe(3);
    expect(game.state.cards[otherField!]!.damage).toBe(0);
    expect(game.state.cards[atBase!]!.damage).toBe(0);
    expect(namedIn(game, "p1", "base", goldId)).toHaveLength(1);
    const [gold] = namedIn(game, "p1", "base", goldId);
    expect(game.state.cards[gold!]!.exhausted).toBe(true);
  });

  it("rejects a play with no unit at a battlefield", () => {
    const game = makeGame({ p1: { hand: [spell.id] }, p2: { base: [unit.id] } }, defs);
    expect(rejectionOf(() => game.play(spell.id)).code).toBe("no_legal_targets");
  });
});
