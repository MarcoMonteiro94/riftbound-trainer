import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const leeSin = free("Lee Sin - Ascetic");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(leeSin, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function activate(game: Game, id: string) {
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: id,
    abilityId: "buffSelf",
  });
  resolveAll(game);
}

describe("Lee Sin - Ascetic: [Shield]. :rb_exhaust:: Buff me. I can have any number of buffs.", () => {
  it("is registered with Shield, the activated ability and anyNumberOfBuffs", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Lee Sin - Ascetic")).toBe(true);
    expect(CARD_SCRIPTS["Lee Sin - Ascetic"]!.keywords).toEqual([{ id: "shield" }]);
    expect(CARD_SCRIPTS["Lee Sin - Ascetic"]!.anyNumberOfBuffs).toBe(true);
  });

  it("gets a second Buff and both add Might", () => {
    const game = makeGame({ p1: { base: [leeSin.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", leeSin.id);
    activate(game, unit!);
    expect(game.state.cards[unit!]!.counters).toEqual({ buff: 1 });
    expect(mightOf(game, unit!)).toBe(6);
    game.edit((draft) => {
      draft.cards[unit!]!.exhausted = false;
    });
    activate(game, unit!);
    expect(game.state.cards[unit!]!.counters).toEqual({ buff: 2 });
    expect(mightOf(game, unit!)).toBe(7);
  });

  it("still needs to be ready to activate", () => {
    const game = makeGame({ p1: { base: [leeSin.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", leeSin.id);
    activate(game, unit!);
    expect(() =>
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: unit!,
        abilityId: "buffSelf",
      }),
    ).toThrow(/exhausted/);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { base: [leeSin.id] } }, defs);
      const [unit] = namedIn(game, "p1", "base", leeSin.id);
      activate(game, unit!);
      game.edit((draft) => {
        draft.cards[unit!]!.exhausted = false;
      });
      activate(game, unit!);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
