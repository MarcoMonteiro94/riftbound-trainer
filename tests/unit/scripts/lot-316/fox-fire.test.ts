import { describe, expect, it } from "vitest";
import { hashState, projectState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  decideOffers,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
  resolveAll,
} from "./helpers";

const fox = free("Fox-Fire");

const unit = (id: string, might: number): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
});

const two = unit("test-might-2", 2);
const three = unit("test-might-3", 3);
const five = unit("test-might-5", 5);
const inBase = unit("test-base-1", 1);
const defs = defsOf(fox, two, three, five, inBase);

function withBattlefield(mights: readonly CardDefinition[]) {
  const game = makeGame(
    {
      p1: { hand: [fox.id] },
      p2: { base: [...mights.map((card) => card.id), inBase.id] },
    },
    defs,
  );
  const ids = namedIn(game, "p2", "base", two.id)
    .concat(namedIn(game, "p2", "base", three.id))
    .concat(namedIn(game, "p2", "base", five.id));
  const onBoard = ids.filter((id) => game.state.cards[id]!.defId !== inBase.id);
  placeAt(game, 0, "p2", onBoard);
  return { game, onBoard };
}

describe("Fox-Fire: [Hidden]. [Action]. Kill any number of units at a battlefield with total Might 4 or less.", () => {
  it("is registered with Hidden", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Fox-Fire")).toBe(true);
    expect(CARD_SCRIPTS["Fox-Fire"]!.keywords).toEqual([{ id: "hidden" }]);
  });

  it("kills any number of units at a battlefield whose total Might is at most 4", () => {
    const { game, onBoard } = withBattlefield([two, two, three]);
    const [a, b, c] = onBoard as [
      (typeof onBoard)[number],
      (typeof onBoard)[number],
      (typeof onBoard)[number],
    ];
    game.play(fox.id);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      params: { min: 0, max: 3, totalMight: { max: 4, mights: [2, 2, 3] } },
    });
    expect([...optionsOf(game)].sort()).toEqual([a, b, c].sort());
    expect([...optionsOf(game)]).not.toContain(inBase.id);
    answer(game, [a, b]);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", two.id)).toHaveLength(2);
    expect(namedIn(game, "p2", "trash", three.id)).toHaveLength(0);
    expect(game.state.cards[c]!.defId).toBe(three.id);
    expect(namedIn(game, "p2", "base", inBase.id)).toHaveLength(1);
  });

  it("rejects an answer whose total Might exceeds 4 and offers only legal answers", () => {
    const { game, onBoard } = withBattlefield([two, two, three]);
    const [a, , c] = onBoard as [
      (typeof onBoard)[number],
      (typeof onBoard)[number],
      (typeof onBoard)[number],
    ];
    game.play(fox.id);
    expect(rejectionOf(() => game.decide([a, c])).code).toBe("invalid_intent");
    const offered = decideOffers(game.state, game.defs).map((intent) => intent.answer);
    expect(offered).toContainEqual([]);
    expect(offered).not.toContainEqual([a, c]);
    // A single Might 5 unit is legal as an option but cannot be chosen.
    const heavy = withBattlefield([five]);
    heavy.game.play(fox.id);
    expect(rejectionOf(() => heavy.game.decide([heavy.onBoard[0]!])).code).toBe("invalid_intent");
  });

  it("accepts choosing zero units and kills nothing", () => {
    const { game, onBoard } = withBattlefield([two]);
    game.play(fox.id);
    answer(game, []);
    resolveAll(game);
    expect(game.state.cards[onBoard[0]!]!.defId).toBe(two.id);
    expect(namedIn(game, "p2", "trash", two.id)).toHaveLength(0);
  });

  it("is deterministic: the same play and answer give the same hash", () => {
    const run = () => {
      const { game, onBoard } = withBattlefield([two, two, three]);
      game.play(fox.id);
      answer(game, [onBoard[0]!, onBoard[1]!]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });

  it("hides the Might values of the pending choice from the other seat", () => {
    const { game } = withBattlefield([two, three]);
    game.play(fox.id);
    const opponent = projectState(game.state, "p2");
    expect(opponent.pendingDecision!.options).toEqual([null, null]);
    expect(opponent.pendingDecision!.params.totalMight).toBeUndefined();
    expect(JSON.stringify(opponent.pendingDecision)).not.toContain("totalMight");
  });
});
