import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  rune,
  type Game,
} from "./helpers";

const rush = free("Blood Rush");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(rush, sergeant, rune);
const providers = DEFAULT_RULES.effectProviders;
const keywords = (game: Game, id: string) =>
  keywordsOf(game.state, game.defs, id as never, providers);

describe("Blood Rush: [Action]. [Repeat] 1. Give a unit [Assault 2].", () => {
  it("is registered with the printed Action timing and Repeat 1", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Blood Rush")).toBe(true);
    expect(CARD_SCRIPTS["Blood Rush"]!.keywords).toEqual([{ id: "repeat", value: { energy: 1 } }]);
    expect(def("Blood Rush").keywords).toEqual([{ id: "action" }]);
  });

  it("unpaid, gives one chosen unit Assault 2 this turn", () => {
    const game = makeGame(
      {
        p1: { hand: [rush.id], base: [sergeant.id, sergeant.id], runes: [rune.id] },
      },
      defs,
    );
    const [first, second] = namedIn(game, "p1", "base", sergeant.id);
    game.play(rush.id);
    game.decide([first!]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, false);
    resolveAll(game);
    expect(keywords(game, first!)).toContainEqual({ id: "assault", value: 2 });
    expect(keywords(game, second!).map(({ id }) => id)).not.toContain("assault");
  });

  it("paid, repeats the effect on a new chosen unit", () => {
    const game = makeGame(
      {
        p1: { hand: [rush.id], base: [sergeant.id, sergeant.id], runes: [rune.id] },
      },
      defs,
    );
    const [first, second] = namedIn(game, "p1", "base", sergeant.id);
    game.play(rush.id);
    game.decide([first!]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, true);
    game.passBoth();
    game.decide([second!]);
    resolveAll(game);
    expect(keywords(game, first!)).toContainEqual({ id: "assault", value: 2 });
    expect(keywords(game, second!)).toContainEqual({ id: "assault", value: 2 });
  });

  it("can target an enemy unit and rejects a play with no unit", () => {
    const game = makeGame(
      { p1: { hand: [rush.id], runes: [rune.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(rush.id);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([enemy!]);
    answer(game, false);
    resolveAll(game);
    expect(keywords(game, enemy!)).toContainEqual({ id: "assault", value: 2 });

    const empty = makeGame({ p1: { hand: [rush.id], runes: [rune.id] } }, defs);
    expect(rejectionOf(() => empty.play(rush.id)).code).toBe("no_legal_targets");
  });
});
