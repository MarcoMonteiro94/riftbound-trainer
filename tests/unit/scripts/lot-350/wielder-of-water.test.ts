import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  dummy,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  type Game,
} from "./helpers";

const wielder = free("Wielder of Water");
const ally = dummy("water-ally", 2);
const enemy = dummy("water-enemy", 3);
const defs = defsOf(wielder, ally, enemy);

function defendAlone(game: Game) {
  const [w] = namedIn(game, "p1", "base", wielder.id);
  placeAt(game, 0, "p1", [w!]);
  const [attacker] = namedIn(game, "p2", "base", enemy.id);
  game.edit((draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
  });
  game.apply({
    type: "standardMove",
    seat: "p2",
    unitIds: [attacker!],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  return { wielderId: w! };
}

describe("Wielder of Water: While I'm attacking or defending alone, I have +2 Might.", () => {
  it("is registered with the alone-and-in-combat passive", () => {
    expect(CARD_SCRIPTS["Wielder of Water"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: {
        kind: "source",
        filter: { inCombat: true, alone: true },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: 2 },
          duration: "whileSourceOnBoard",
        },
      ],
    });
  });

  it("has 2 Might outside combat and +2 while attacking alone", () => {
    const out = makeGame({ p1: { base: [wielder.id] } }, defs);
    const [idle] = namedIn(out, "p1", "base", wielder.id);
    expect(mightOf(out, idle!)).toBe(2);

    const game = makeGame({ p1: { base: [wielder.id] }, p2: { base: [enemy.id] } }, defs);
    const [w] = namedIn(game, "p1", "base", wielder.id);
    const [e] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p2", [e!]);
    attack(game, [w!]);
    expect(game.state.showdown?.combat?.designations[w!]).toBe("attacker");
    expect(mightOf(game, w!)).toBe(4);
  });

  it("has +2 while defending alone", () => {
    const game = makeGame({ p1: { base: [wielder.id] }, p2: { base: [enemy.id] } }, defs);
    const { wielderId } = defendAlone(game);
    expect(game.state.showdown?.combat?.designations[wielderId]).toBe("defender");
    expect(mightOf(game, wielderId)).toBe(4);
  });

  it("loses the bonus when another friendly unit is at its location", () => {
    const game = makeGame({ p1: { base: [wielder.id, ally.id] }, p2: { base: [enemy.id] } }, defs);
    const [w] = namedIn(game, "p1", "base", wielder.id);
    const [a] = namedIn(game, "p1", "base", ally.id);
    const [e] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p2", [e!]);
    attack(game, [w!, a!]);
    expect(mightOf(game, w!)).toBe(2);
  });
});
