import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  field,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  resolveAll,
  type Game,
} from "./helpers";

const khazix = free("Kha'Zix - Mutating Horror");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(khazix, poro, sergeant);

function p1Attacks(game: Game, attackerId: string) {
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [attackerId as never],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  resolveAll(game);
}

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

describe("Kha'Zix - Mutating Horror: [Ambush]. When I attack or defend, if an enemy unit is alone here, +2 Might and 2 XP.", () => {
  it("is registered with Ambush and both attack/defend triggers", () => {
    expect(CARD_SCRIPTS["Kha'Zix - Mutating Horror"]!.keywords).toEqual([{ id: "ambush" }]);
    expect(CARD_SCRIPTS["Kha'Zix - Mutating Horror"]!.abilities).toMatchObject([
      { trigger: { event: "combatStarted", role: "attacker", filter: { self: true } } },
      { trigger: { event: "combatStarted", role: "defender", filter: { self: true } } },
    ]);
  });

  it("attacks with an enemy alone here, gaining +2 Might this turn and 2 XP", () => {
    const game = makeGame({ p1: { base: [khazix.id] }, p2: { base: [poro.id] } }, defs);
    const [attacker] = namedIn(game, "p1", "base", khazix.id);
    const [defender] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [defender!]);
    p1Attacks(game, attacker!);
    expect(mightOf(game, attacker!)).toBe(4 + 2);
    expect(game.state.players.p1.xp ?? 0).toBe(2);
  });

  it("defends with an enemy alone here, gaining +2 Might this turn and 2 XP", () => {
    const game = makeGame({ p1: { base: [khazix.id] }, p2: { base: [sergeant.id] } }, defs);
    const [defender] = namedIn(game, "p1", "base", khazix.id);
    const [attacker] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [defender!]);
    p2Attacks(game, attacker!);
    expect(mightOf(game, defender!)).toBe(4 + 2);
    expect(game.state.players.p1.xp ?? 0).toBe(2);
  });

  it("does not trigger when the enemy is not alone here", () => {
    const game = makeGame(
      { p1: { base: [khazix.id] }, p2: { base: [poro.id, sergeant.id] } },
      defs,
    );
    const [attacker] = namedIn(game, "p1", "base", khazix.id);
    const [defender, other] = namedIn(game, "p2", "base", poro.id).concat(
      namedIn(game, "p2", "base", sergeant.id),
    );
    placeAt(game, 0, "p2", [defender!, other!]);
    p1Attacks(game, attacker!);
    expect(field(game, 0).units).toEqual(expect.arrayContaining([attacker, defender, other]));
    expect(mightOf(game, attacker!)).toBe(4);
    expect(game.state.players.p1.xp ?? 0).toBe(0);
  });
});
