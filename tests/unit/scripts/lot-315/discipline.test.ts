import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  handOf,
  makeGame,
  namedIn,
  opponentsTurn,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const discipline = free("Discipline");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(discipline, sergeant, gust);
const providers = DEFAULT_RULES.effectProviders;

const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

describe("Discipline: [Reaction]. Give a unit +2 :rb_might: this turn. Draw 1.", () => {
  it("is registered with the printed [Reaction] timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Discipline")).toBe(true);
    expect(def("Discipline").keywords).toEqual([{ id: "reaction" }]);
  });

  it("gives +2 Might this turn and draws 1", () => {
    const game = makeGame(
      {
        p1: {
          hand: [discipline.id],
          base: [sergeant.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(discipline.id);
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(6);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(mightOf(game, unit!)).toBe(4);
  });

  it("can target an enemy unit and rejects a play with no unit", () => {
    const game = makeGame({ p1: { hand: [discipline.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(discipline.id);
    resolveAll(game);
    expect(mightOf(game, enemy!)).toBe(6);

    const empty = makeGame({ p1: { hand: [discipline.id] } }, defs);
    expect(rejectionOf(() => empty.play(discipline.id)).code).toBe("no_legal_targets");
  });

  it("is a [Reaction]: playable on the opponent's turn", () => {
    const game = makeGame(
      { p1: { hand: [discipline.id], base: [sergeant.id] }, p2: { mainDeck: [gust.id] } },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    opponentsTurn(game);
    game.play(discipline.id);
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(6);
    expect(handOf(game, "p1")).toEqual([]);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [discipline.id],
            base: [sergeant.id],
            mainDeck: Array<string>(4).fill(gust.id),
          },
          p2: { mainDeck: Array<string>(4).fill(gust.id) },
        },
        defs,
      );
      game.play(discipline.id);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
