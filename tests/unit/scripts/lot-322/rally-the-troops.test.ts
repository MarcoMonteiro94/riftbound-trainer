import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, settle, type Game } from "./helpers";

const rally = free("Rally the Troops");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const marker = { ...free("Gust"), id: "tokenMaker", name: "TokenMaker" };
const makerScript = {
  name: "TokenMaker",
  abilities: [],
  effect: { kind: "createToken", token: "Gold", count: 1, location: "base" },
};
const defs = defsOf(rally, sergeant, poro, marker);
const providers = DEFAULT_RULES.effectProviders;

const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

describe("Rally the Troops: [Action]. When a friendly unit is played this turn, buff it. Draw 1.", () => {
  it("is registered with a this-turn Delayed Trigger on cardPlayed", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rally the Troops")).toBe(true);
    expect(CARD_SCRIPTS["Rally the Troops"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "createDelayed",
          delayed: {
            window: { duration: "thisTurn" },
            ability: {
              kind: "triggered",
              trigger: { event: "cardPlayed", filter: { type: "unit", controller: "friendly" } },
              effect: { kind: "buff", target: { bound: "it" } },
            },
          },
        },
        { kind: "draw", amount: 1 },
      ],
    });
  });

  it("buffs only the friendly units played after it, reading the permanent on the board", () => {
    const game = makeGame(
      {
        p1: {
          hand: [rally.id, sergeant.id, sergeant.id],
          base: [poro.id],
          mainDeck: Array<string>(8).fill(sergeant.id),
        },
        p2: { base: [sergeant.id], mainDeck: Array<string>(8).fill(sergeant.id) },
      },
      defs,
    );
    const [existing] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    const before = mightOf(game, existing!);
    game.play(rally.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", sergeant.id)).toHaveLength(3);

    game.play(sergeant.id);
    resolveAll(game);
    const played = namedIn(game, "p1", "base", sergeant.id);
    expect(played).toHaveLength(1);
    expect(game.state.cards[played[0]!]!.counters).toEqual({ buff: 1 });
    expect(mightOf(game, played[0]!)).toBe(5);
    expect(mightOf(game, existing!)).toBe(before);
    expect(mightOf(game, enemy!)).toBe(4);

    game.play(sergeant.id);
    resolveAll(game);
    const playedTwo = namedIn(game, "p1", "base", sergeant.id);
    expect(playedTwo).toHaveLength(2);
    expect(game.state.cards[playedTwo[1]!]!.counters).toEqual({ buff: 1 });
    expect(game.state.cards[playedTwo[0]!]!.counters).toEqual({ buff: 1 });
  });

  it("expires at the end of the turn: a unit played next turn is not buffed", () => {
    const game = makeGame(
      {
        p1: {
          hand: [rally.id, sergeant.id, sergeant.id],
          mainDeck: Array<string>(8).fill(sergeant.id),
        },
        p2: { mainDeck: Array<string>(8).fill(sergeant.id) },
      },
      defs,
    );
    game.play(rally.id);
    resolveAll(game);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(game.state.delayed).toEqual([]);
    game.play(sergeant.id);
    resolveAll(game);
    const [late] = namedIn(game, "p1", "base", sergeant.id);
    expect(game.state.cards[late!]!.counters).toBeUndefined();
    expect(mightOf(game, late!)).toBe(4);
  });

  it("does not buff a token created without being played", () => {
    const game = makeGame(
      {
        p1: {
          hand: [rally.id, marker.id],
          mainDeck: Array<string>(8).fill(sergeant.id),
        },
        p2: { mainDeck: Array<string>(8).fill(sergeant.id) },
      },
      defs,
      [makerScript],
    );
    game.play(rally.id);
    resolveAll(game);
    game.play(marker.id);
    resolveAll(game);
    const [token] = namedIn(game, "p1", "base", "token:Gold");
    expect(token).toBeDefined();
    expect(game.state.cards[token!]!.counters).toBeUndefined();
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [rally.id, sergeant.id],
            mainDeck: Array<string>(8).fill(sergeant.id),
          },
          p2: { base: [poro.id], mainDeck: Array<string>(8).fill(sergeant.id) },
        },
        defs,
      );
      game.play(rally.id);
      resolveAll(game);
      game.play(sergeant.id);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
