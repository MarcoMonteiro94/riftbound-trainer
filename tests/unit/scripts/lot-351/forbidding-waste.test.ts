import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  resolveAll,
  type Game,
} from "./helpers";

const waste = def("Forbidding Waste");
const sergeant = def("Vanguard Sergeant");
const defs = defsOf(waste, sergeant);

function p2Attacks(game: Game, attackerId: string) {
  game.edit((draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
  });
  game.apply({
    type: "standardMove",
    seat: "p2",
    unitIds: [attackerId as never],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  resolveAll(game);
}

describe("Forbidding Waste: While a unit here is defending alone, it has -2 Might.", () => {
  it("is registered with the defending-alone -2 Might passive", () => {
    expect(CARD_SCRIPTS["Forbidding Waste"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", location: "here", role: "defender", alone: true },
          op: { kind: "modifyMight", amount: -2 },
        },
      ],
    });
  });

  it("gives -2 Might to a unit defending alone here", () => {
    const game = makeGame({ p1: { base: [sergeant.id] }, p2: { base: [sergeant.id] } }, defs);
    const [defender] = namedIn(game, "p1", "base", sergeant.id);
    const [attacker] = namedIn(game, "p2", "base", sergeant.id);
    becomeField(game, 0, "Forbidding Waste", "p1");
    placeAt(game, 0, "p1", [defender!]);
    p2Attacks(game, attacker!);
    expect(mightOf(game, defender!)).toBe(4 - 2);
  });

  it("does not apply with another friendly unit here", () => {
    const game = makeGame(
      { p1: { base: [sergeant.id, sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [defender, ally] = namedIn(game, "p1", "base", sergeant.id);
    const [attacker] = namedIn(game, "p2", "base", sergeant.id);
    becomeField(game, 0, "Forbidding Waste", "p1");
    placeAt(game, 0, "p1", [defender!, ally!]);
    p2Attacks(game, attacker!);
    expect(mightOf(game, defender!)).toBe(4);
  });

  it("does not apply to an attacker here", () => {
    const game = makeGame({ p1: { base: [sergeant.id] }, p2: { base: [sergeant.id] } }, defs);
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    const [defender] = namedIn(game, "p2", "base", sergeant.id);
    becomeField(game, 0, "Forbidding Waste", "p2");
    placeAt(game, 0, "p2", [defender!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(mightOf(game, attacker!)).toBe(4);
  });
});
