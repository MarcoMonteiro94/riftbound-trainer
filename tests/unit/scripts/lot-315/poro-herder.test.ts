import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const herder = free("Poro Herder");
const daringPoro = def("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(herder, daringPoro, sergeant, gust);
const providers = DEFAULT_RULES.effectProviders;

const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

describe("Poro Herder: When you play me, if you control a Poro, buff me and draw 1.", () => {
  it("is registered with the play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Poro Herder")).toBe(true);
    expect(CARD_SCRIPTS["Poro Herder"]!.abilities).toHaveLength(1);
  });

  it("buffs itself and draws 1 when its controller controls a Poro", () => {
    const game = makeGame(
      {
        p1: { hand: [herder.id], base: [daringPoro.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    game.play(herder.id);
    resolveAll(game);
    const [played] = namedIn(game, "p1", "base", herder.id);
    expect(mightOf(game, played!)).toBe(4);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("does nothing without a Poro under its controller", () => {
    const withoutPoro = makeGame(
      {
        p1: { hand: [herder.id], base: [sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    withoutPoro.play(herder.id);
    resolveAll(withoutPoro);
    const [played] = namedIn(withoutPoro, "p1", "base", herder.id);
    expect(mightOf(withoutPoro, played!)).toBe(3);
    expect(withoutPoro.state.players.p1.hand).toHaveLength(0);

    const opponentPoro = makeGame(
      {
        p1: { hand: [herder.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [daringPoro.id] },
      },
      defs,
    );
    opponentPoro.play(herder.id);
    resolveAll(opponentPoro);
    const [other] = namedIn(opponentPoro, "p1", "base", herder.id);
    expect(mightOf(opponentPoro, other!)).toBe(3);
    expect(opponentPoro.state.players.p1.hand).toHaveLength(0);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [herder.id],
            base: [daringPoro.id],
            mainDeck: Array<string>(4).fill(gust.id),
          },
          p2: { mainDeck: Array<string>(4).fill(gust.id) },
        },
        defs,
      );
      game.play(herder.id);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
