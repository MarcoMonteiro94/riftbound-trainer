import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const whiteflame = free("Whiteflame Protector");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(whiteflame, poro, sergeant);
const providers = DEFAULT_RULES.effectProviders;

const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

describe("Whiteflame Protector: When you play me, give a unit +8 :rb_might: this turn.", () => {
  it("is registered with the play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Whiteflame Protector")).toBe(true);
    expect(CARD_SCRIPTS["Whiteflame Protector"]!.abilities).toHaveLength(1);
  });

  it("offers every unit on the board and gives the chosen enemy +8 Might this turn", () => {
    const game = makeGame(
      { p1: { hand: [whiteflame.id], base: [poro.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(whiteflame.id);
    settle(game);
    const [self] = namedIn(game, "p1", "base", whiteflame.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([friendly!, self!, enemy!].sort());
    game.decide([enemy!]);
    resolveAll(game);
    expect(mightOf(game, enemy!)).toBe(12);
    expect(mightOf(game, friendly!)).toBe(2);
    expect(mightOf(game, self!)).toBe(8);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(mightOf(game, enemy!)).toBe(4);
  });

  it("takes the only unit (itself) without asking", () => {
    const game = makeGame({ p1: { hand: [whiteflame.id] } }, defs);
    game.play(whiteflame.id);
    expect(game.state.pendingDecision).toBeNull();
    settle(game);
    resolveAll(game);
    const [self] = namedIn(game, "p1", "base", whiteflame.id);
    expect(mightOf(game, self!)).toBe(16);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame(
        { p1: { hand: [whiteflame.id], base: [poro.id] }, p2: { base: [sergeant.id] } },
        defs,
      );
      const [enemy] = namedIn(game, "p2", "base", sergeant.id);
      game.play(whiteflame.id);
      settle(game);
      game.decide([enemy!]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
