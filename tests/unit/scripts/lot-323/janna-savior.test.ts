import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
} from "./helpers";

const janna = free("Janna - Savior");
const unit = free("Vanguard Sergeant");
const defs = defsOf(janna, unit);

describe("Janna - Savior: [Reaction]. When you play me, heal your units here, then move up to one enemy unit from here to its base.", () => {
  it("is registered with Reaction and the play heal-and-move trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Janna - Savior")).toBe(true);
    expect(def("Janna - Savior").keywords).toContainEqual({ id: "reaction" });
    expect(CARD_SCRIPTS["Janna - Savior"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "heal", target: { type: "unit", controller: "friendly", location: "here" } },
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", location: "here" },
            count: { upTo: 1 },
            bind: "enemy",
          },
          { kind: "move", units: { bound: "enemy" }, to: { baseOf: { bound: "enemy" } } },
        ],
      },
    });
  });

  it("heals your units here and moves only an enemy unit here to its base", () => {
    const game = makeGame(
      {
        p1: { hand: [janna.id], base: [unit.id, unit.id] },
        p2: { base: [unit.id, unit.id, unit.id] },
      },
      defs,
    );
    becomeField(game, 0, "Vanguard Sergeant", "p1");
    const [mine, awayMine] = namedIn(game, "p1", "base", unit.id);
    const [enemyHere, otherEnemyHere, enemyAway] = namedIn(game, "p2", "base", unit.id);
    placeAt(game, 0, "p1", [mine!, enemyHere!, otherEnemyHere!]);
    game.edit((draft) => {
      draft.cards[mine!]!.damage = 2;
      draft.cards[awayMine!]!.damage = 1;
    });
    game.play(janna.id, { location: { kind: "battlefield", id: field(game, 0).card } });
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([enemyHere!, otherEnemyHere!].sort());
    expect(options).not.toContain(enemyAway);
    expect(options).not.toContain(mine);
    game.decide([enemyHere!]);
    resolveAll(game);
    expect(game.state.cards[mine!]!.damage).toBe(0);
    expect(game.state.cards[awayMine!]!.damage).toBe(1);
    expect(game.state.players.p2.base).toContain(enemyHere!);
    expect(game.state.players.p2.base).toContain(enemyAway!);
    expect(game.state.battlefields[0]!.units).not.toContain(enemyHere!);
    expect(game.state.battlefields[0]!.units).toContain(otherEnemyHere!);
  });

  it("plays without moving anything when no enemy unit is here", () => {
    const game = makeGame(
      { p1: { hand: [janna.id], base: [unit.id] }, p2: { base: [unit.id] } },
      defs,
    );
    becomeField(game, 0, "Vanguard Sergeant", "p1");
    const [mine] = namedIn(game, "p1", "base", unit.id);
    const [enemyAway] = namedIn(game, "p2", "base", unit.id);
    placeAt(game, 0, "p1", [mine!]);
    game.play(janna.id, { location: { kind: "battlefield", id: field(game, 0).card } });
    resolveAll(game);
    expect(game.state.players.p2.base).toContain(enemyAway!);
    expect(namedIn(game, "p1", "base", janna.id)).toHaveLength(0);
  });
});
