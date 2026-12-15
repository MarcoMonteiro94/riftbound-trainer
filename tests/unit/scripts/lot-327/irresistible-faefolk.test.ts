import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const faefolk = free("Irresistible Faefolk");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(faefolk, sergeant);

function moveToField(game: Game, unit: string, index: 0 | 1 = 0) {
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [unit as never],
    destination: { kind: "battlefield", id: field(game, index).card },
  });
  settle(game);
}

describe("Irresistible Faefolk: When I move to a battlefield, you may move an enemy unit to that battlefield.", () => {
  it("is registered with the move trigger and may", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Irresistible Faefolk")).toBe(true);
    expect(CARD_SCRIPTS["Irresistible Faefolk"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", controller: "enemy", not: { location: "here" } },
              count: { exact: 1 },
              bind: "enemy",
            },
            { kind: "move", units: { bound: "enemy" }, to: { eventLocation: "to" } },
          ],
        },
      },
    });
  });

  it("offers enemy units not already there, and on yes moves the chosen one to that battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [faefolk.id, sergeant.id] },
        p2: { base: [sergeant.id, sergeant.id, sergeant.id] },
      },
      defs,
    );
    const [myUnit] = namedIn(game, "p1", "base", sergeant.id);
    const [enemyHere, enemyBase, enemyOther] = namedIn(game, "p2", "base", sergeant.id);
    const [faefolkId] = namedIn(game, "p1", "base", faefolk.id);
    placeAt(game, 0, "p2", [myUnit!, enemyHere!]);
    moveToField(game, faefolkId!);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([enemyBase!, enemyOther!].sort());
    game.decide([enemyBase!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(enemyBase);
    expect(game.state.battlefields[0]!.units).toContain(enemyHere);
    expect(game.state.players.p2.base).not.toContain(enemyBase);
  });

  it("declining leaves the enemy unit where it was", () => {
    const game = makeGame({ p1: { base: [faefolk.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    const [faefolkId] = namedIn(game, "p1", "base", faefolk.id);
    moveToField(game, faefolkId!);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, false);
    resolveAll(game);
    expect(game.state.players.p2.base).toEqual([enemy]);
    expect(game.state.battlefields[0]!.units).not.toContain(enemy);
  });

  it("does not ask when there is no enemy unit to move", () => {
    const game = makeGame({ p1: { base: [faefolk.id] }, p2: {} }, defs);
    const [faefolkId] = namedIn(game, "p1", "base", faefolk.id);
    moveToField(game, faefolkId!);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(faefolkId);
  });

  it("does not trigger when it moves to its base", () => {
    const game = makeGame({ p1: { base: [faefolk.id] }, p2: { base: [sergeant.id] } }, defs);
    const [faefolkId] = namedIn(game, "p1", "base", faefolk.id);
    placeAt(game, 0, "p1", [faefolkId!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [faefolkId!],
      destination: { kind: "base", seat: "p1" },
    });
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(namedIn(game, "p2", "base", sergeant.id)).toHaveLength(1);
  });
});
