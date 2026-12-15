import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, settle, type Game } from "./helpers";

const stand = free("Stand United");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const herder = free("Poro Herder");
const defs = defsOf(stand, sergeant, poro, herder);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

describe("Stand United: [Hidden]. [Action]. Buff a friendly unit. Buffs give an additional +1 Might to friendly units this turn.", () => {
  it("is registered with Hidden", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Stand United")).toBe(true);
    expect(CARD_SCRIPTS["Stand United"]!.keywords).toEqual([{ id: "hidden" }]);
  });

  it("buffs the chosen unit and raises every friendly Buff this turn", () => {
    const game = makeGame(
      {
        p1: { hand: [stand.id], base: [sergeant.id, poro.id, sergeant.id] },
        p2: { base: [sergeant.id, poro.id] },
      },
      defs,
    );
    const [target, alreadyBuffed] = namedIn(game, "p1", "base", sergeant.id);
    const [plain] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    const [enemyPoro] = namedIn(game, "p2", "base", poro.id);
    game.edit((draft) => {
      draft.cards[alreadyBuffed!]!.counters = { buff: 1 };
      draft.cards[enemy!]!.counters = { buff: 1 };
      draft.cards[enemyPoro!]!.counters = { buff: 1 };
    });
    game.play(stand.id);
    game.decide([target!]);
    resolveAll(game);
    // Stand United's own Buff is worth +2, and the pre-existing Buff too.
    expect(mightOf(game, target!)).toBe(6);
    expect(mightOf(game, alreadyBuffed!)).toBe(6);
    expect(mightOf(game, plain!)).toBe(2);
    // Enemy Buffs get no bonus.
    expect(mightOf(game, enemy!)).toBe(5);
    expect(mightOf(game, enemyPoro!)).toBe(3);
  });

  it("the bonus ends at the end of the turn", () => {
    const game = makeGame({ p1: { hand: [stand.id], base: [sergeant.id] } }, defs);
    const [target] = namedIn(game, "p1", "base", sergeant.id);
    game.play(stand.id);
    resolveAll(game);
    expect(mightOf(game, target!)).toBe(6);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    expect(mightOf(game, target!)).toBe(5);
  });

  it("a Buff added after it resolved also gets the bonus", () => {
    const game = makeGame(
      {
        p1: { hand: [stand.id, herder.id], base: [poro.id] },
      },
      defs,
    );
    game.play(stand.id);
    resolveAll(game);
    game.play(herder.id);
    resolveAll(game);
    const [played] = namedIn(game, "p1", "base", herder.id);
    expect(mightOf(game, played!)).toBe(5);
  });

  it("cannot be played without a friendly unit", () => {
    const game = makeGame({ p1: { hand: [stand.id] }, p2: { base: [sergeant.id] } }, defs);
    expect(() => game.play(stand.id)).toThrow(/No legal choice/);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [stand.id], base: [sergeant.id, poro.id] } }, defs);
      const [target] = namedIn(game, "p1", "base", sergeant.id);
      game.play(stand.id);
      game.decide([target!]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
