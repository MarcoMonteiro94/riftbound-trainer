import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const card = free("Heart of Dark Ice");
const unit = free("Vanguard Sergeant");
const enemy = free("Vanguard Sergeant");
const defs = defsOf(card, unit, enemy);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function activate(game: Game, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "exhaustGiveMight",
  });
}

describe("Heart of Dark Ice: :rb_exhaust:: Give a unit +3 :rb_might: this turn.", () => {
  it("is registered with the activated cost and giveMight effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Heart of Dark Ice")).toBe(true);
    expect(CARD_SCRIPTS["Heart of Dark Ice"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
          { kind: "giveMight", target: { bound: "target" }, amount: 3, duration: "thisTurn" },
        ],
      },
    });
  });

  it("exhausts to give any unit +3 Might this turn, and cannot be used exhausted", () => {
    const game = makeGame({ p1: { base: [card.id, unit.id] }, p2: { base: [enemy.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    const [mine] = namedIn(game, "p1", "base", unit.id);
    const [theirs] = namedIn(game, "p2", "base", enemy.id);
    activate(game, gear!);
    expect([...(game.state.pendingDecision!.options as string[])].sort()).toEqual(
      [mine!, theirs!].sort(),
    );
    game.decide([theirs!]);
    resolveAll(game);
    expect(mightOf(game, theirs!)).toBe(4 + 3);
    expect(mightOf(game, mine!)).toBe(4);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    expect(rejectionOf(() => activate(game, gear!)).code).toBe("card_exhausted");
  });

  it("has no legal target with no unit on the board", () => {
    const game = makeGame({ p1: { base: [card.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    expect(rejectionOf(() => activate(game, gear!)).code).toBe("no_legal_targets");
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
      const [gear] = namedIn(game, "p1", "base", card.id);
      const [mine] = namedIn(game, "p1", "base", unit.id);
      activate(game, gear!);
      if (game.state.pendingDecision !== null) game.decide([mine!]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
