import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, placeAt, resolveAll, type Game } from "./helpers";

const spell = free("Emperor's Divide");
const unit = free("Vanguard Sergeant");
const gear = free("Brutalizer");
const defs = defsOf(spell, unit, gear);

function cast(game: Game, pick?: readonly string[]) {
  game.play(spell.id);
  if (game.state.pendingDecision !== null) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide(pick ?? []);
  }
  resolveAll(game);
}

function staged() {
  const game = makeGame(
    {
      p1: { hand: [spell.id], base: [unit.id, unit.id, unit.id] },
      p2: { base: [unit.id] },
    },
    defs,
  );
  const [fieldA, fieldB, atBase] = namedIn(game, "p1", "base", unit.id);
  const [enemy] = namedIn(game, "p2", "base", unit.id);
  placeAt(game, 0, "p1", [fieldA!, enemy!]);
  placeAt(game, 1, "p1", [fieldB!]);
  return { game, fieldA: fieldA!, fieldB: fieldB!, atBase: atBase!, enemy: enemy! };
}

describe("Emperor's Divide: [Hidden]. [Action]. Move any number of friendly units at a battlefield to their base.", () => {
  it("is registered with Hidden and the any-number move", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Emperor's Divide")).toBe(true);
    expect(CARD_SCRIPTS["Emperor's Divide"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(def("Emperor's Divide").keywords).toContainEqual({ id: "action" });
    expect(CARD_SCRIPTS["Emperor's Divide"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "friendly", location: "battlefield" },
          count: "anyNumber",
        },
        { kind: "move" },
      ],
    });
  });

  it("offers only friendly units at battlefields and moves the chosen ones to their base", () => {
    const { game, fieldA, fieldB, atBase, enemy } = staged();
    game.play(spell.id);
    expect([...(game.state.pendingDecision!.options as string[])].sort()).toEqual(
      [fieldA, fieldB].sort(),
    );
    game.decide([fieldA]);
    resolveAll(game);
    expect(game.state.players.p1.base).toContain(fieldA);
    expect(game.state.players.p1.base).toContain(atBase);
    expect(game.state.battlefields[0]!.units).toEqual([enemy]);
    expect(game.state.battlefields[1]!.units).toEqual([fieldB]);
  });

  it("moves any number, including all and none", () => {
    const all = staged();
    all.game.play(spell.id);
    all.game.decide([all.fieldA, all.fieldB]);
    resolveAll(all.game);
    expect(all.game.state.battlefields[0]!.units).toEqual([all.enemy]);
    expect(all.game.state.battlefields[1]!.units).toEqual([]);
    expect(all.game.state.players.p1.base).toEqual(
      expect.arrayContaining([all.fieldA, all.fieldB, all.atBase]),
    );

    const none = staged();
    none.game.play(spell.id);
    none.game.decide([]);
    resolveAll(none.game);
    expect(none.game.state.battlefields[0]!.units).toContain(none.fieldA);
    expect(none.game.state.battlefields[1]!.units).toContain(none.fieldB);
  });

  it("resolves with no friendly unit at a battlefield", () => {
    const game = makeGame({ p1: { hand: [spell.id] } }, defs);
    cast(game);
    expect(namedIn(game, "p1", "trash", spell.id)).toHaveLength(1);
  });
});
