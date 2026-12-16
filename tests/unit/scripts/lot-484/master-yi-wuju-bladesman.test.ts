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

const yi = free("Master Yi - Wuju Bladesman");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(yi, poro, sergeant);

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

describe("Master Yi - Wuju Bladesman: While a friendly unit defends alone, it gets +2 Might.", () => {
  it("is registered with the defend-alone Might passive", () => {
    expect(CARD_SCRIPTS["Master Yi - Wuju Bladesman"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", role: "defender", alone: true },
          op: { kind: "modifyMight", amount: 2 },
        },
      ],
    });
  });

  it("gives +2 Might to a friendly unit defending alone", () => {
    const game = makeGame(
      { p1: { legend: yi.id, base: [poro.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [defender] = namedIn(game, "p1", "base", poro.id);
    const [attacker] = namedIn(game, "p2", "base", sergeant.id);
    const baseMight = def("Daring Poro").might!;
    placeAt(game, 0, "p1", [defender!]);
    p2Attacks(game, attacker!);
    expect(mightOf(game, defender!)).toBe(baseMight + 2);
  });

  it("does not give the bonus while another friendly unit is at the battlefield", () => {
    const game = makeGame(
      {
        p1: { legend: yi.id, base: [poro.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [defender] = namedIn(game, "p1", "base", poro.id);
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [attacker] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [defender!, ally!]);
    p2Attacks(game, attacker!);
    expect(mightOf(game, defender!)).toBe(def("Daring Poro").might);
  });

  it("does not give the bonus to an attacker", () => {
    const game = makeGame(
      { p1: { legend: yi.id, base: [sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    const [defender] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [defender!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(mightOf(game, attacker!)).toBe(def("Vanguard Sergeant").might);
  });
});
