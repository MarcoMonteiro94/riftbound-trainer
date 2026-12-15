import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  cast,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
} from "../lot-319/helpers";

const storm = free("Sudden Storm");
const attacker = free("Tibbers");
const defender = free("Vanguard Sergeant");
const defs = defsOf(storm, attacker, defender);

function combat() {
  const game = makeGame(
    {
      p1: { hand: [storm.id], base: [attacker.id] },
      p2: { base: [defender.id] },
    },
    defs,
  );
  const [mine] = namedIn(game, "p1", "base", attacker.id);
  const [foe] = namedIn(game, "p2", "base", defender.id);
  placeAt(game, 0, "p2", [foe!]);
  attack(game, [mine!]);
  resolveAll(game);
  return { game, mine: mine!, foe: foe! };
}

describe("Sudden Storm: Deal 2 to a unit at a battlefield. If it's attacking, deal 4 instead.", () => {
  it("is registered with Hidden and the attacking conditional deal", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sudden Storm")).toBe(true);
    expect(CARD_SCRIPTS["Sudden Storm"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(CARD_SCRIPTS["Sudden Storm"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [{ kind: "choose" }, { kind: "if" }],
    });
  });

  it("deals 4 to an attacking unit at the battlefield", () => {
    const { game, mine } = combat();
    cast(game, storm.id, [[mine]]);
    expect(game.state.cards[mine]!.damage).toBe(4);
  });

  it("deals 2 to a defending unit at the battlefield", () => {
    const { game, foe } = combat();
    cast(game, storm.id, [[foe]]);
    expect(game.state.cards[foe]!.damage).toBe(2);
  });

  it("deals 2 outside a Combat to a unit at a battlefield", () => {
    const game = makeGame({ p1: { hand: [storm.id] }, p2: { base: [defender.id] } }, defs);
    const [foe] = namedIn(game, "p2", "base", defender.id);
    placeAt(game, 0, "p2", [foe!]);
    cast(game, storm.id, [[foe!]]);
    expect(game.state.cards[foe!]!.damage).toBe(2);
  });

  it("has no legal target when only a unit in a Base exists", () => {
    const game = makeGame({ p1: { hand: [storm.id] }, p2: { base: [defender.id] } }, defs);
    expect(rejectionOf(() => game.play(storm.id)).code).toBe("no_legal_targets");
  });
});
