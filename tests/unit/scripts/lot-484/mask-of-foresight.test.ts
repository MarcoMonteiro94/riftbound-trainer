import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  resolveAll,
  type Game,
} from "./helpers";

const mask = free("Mask of Foresight");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(mask, sergeant);

function p2Attacks(game: Game, attackerId: string) {
  game.edit((draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
  });
  game.apply({
    type: "standardMove",
    seat: "p2",
    unitIds: [attackerId],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  resolveAll(game);
}

describe("Mask of Foresight: When a friendly unit attacks or defends alone, give it +1 Might this turn.", () => {
  it("is registered with attack and defend alone triggers", () => {
    expect(CARD_SCRIPTS["Mask of Foresight"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: {
          event: "combatStarted",
          role: "attacker",
          filter: { type: "unit", controller: "friendly", alone: true },
        },
        effect: { kind: "giveMight", target: { bound: "it" }, amount: 1, duration: "thisTurn" },
      },
      {
        kind: "triggered",
        trigger: {
          event: "combatStarted",
          role: "defender",
          filter: { type: "unit", controller: "friendly", alone: true },
        },
        effect: { kind: "giveMight", target: { bound: "it" }, amount: 1, duration: "thisTurn" },
      },
    ]);
  });

  it("gives +1 Might to a friendly unit attacking alone", () => {
    const game = makeGame(
      { p1: { base: [mask.id, sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    const [defender] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [defender!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(def("Vanguard Sergeant").might! + 1);
  });

  it("gives +1 Might to a friendly unit defending alone", () => {
    const game = makeGame(
      { p1: { base: [mask.id, sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [defender] = namedIn(game, "p1", "base", sergeant.id);
    const [attacker] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [defender!]);
    p2Attacks(game, attacker!);
    expect(mightOf(game, defender!)).toBe(def("Vanguard Sergeant").might! + 1);
  });

  it("does not trigger when another friendly unit is at the battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [mask.id, sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [unit, ally] = namedIn(game, "p1", "base", sergeant.id);
    const [defender] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [defender!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!, ally!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(def("Vanguard Sergeant").might);
    expect(mightOf(game, ally!)).toBe(def("Vanguard Sergeant").might);
  });
});
