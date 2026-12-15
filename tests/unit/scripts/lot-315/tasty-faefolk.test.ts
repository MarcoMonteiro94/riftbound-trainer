import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  EXECUTE_SCRIPT,
  answer,
  baseOf,
  def,
  defsOf,
  execute,
  free,
  makeGame,
  namedIn,
  resolveAll,
  type Game,
} from "./helpers";

const tasty = free("Tasty Faefolk");
const kill = execute();
const gust = free("Gust");
const rune = def("Calm Rune");
const defs = defsOf(tasty, kill, gust, rune);
const providers = DEFAULT_RULES.effectProviders;

const keywordsOfCard = (game: Game, id: CardInstanceId) =>
  keywordsOf(game.state, game.defs, id, providers);

describe("Tasty Faefolk: [Accelerate]. [Deathknell] — Channel 2 runes exhausted and draw 1.", () => {
  it("is registered with Accelerate and Deathknell", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Tasty Faefolk")).toBe(true);
    expect(CARD_SCRIPTS["Tasty Faefolk"]!.keywords?.map(({ id }) => id)).toEqual([
      "accelerate",
      "deathknell",
    ]);
  });

  it("channels 2 exhausted runes and draws 1 when it dies", () => {
    const game = makeGame(
      {
        p1: {
          base: [tasty.id],
          hand: [kill.id],
          mainDeck: Array<string>(4).fill(gust.id),
          runeDeck: Array<string>(3).fill(rune.id),
        },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
      [EXECUTE_SCRIPT],
    );
    const [unit] = namedIn(game, "p1", "base", tasty.id);
    game.play(kill.id);
    resolveAll(game);
    expect(game.state.cards[unit!]).toBeUndefined();
    const channeled = baseOf(game, "p1").filter((id) => game.state.cards[id]!.defId === rune.id);
    expect(channeled).toHaveLength(2);
    for (const id of channeled) expect(game.state.cards[id]!.exhausted).toBe(true);
    expect(game.state.players.p1.runeDeck).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("has Accelerate: enters ready only when the optional cost is paid", () => {
    const run = (pay: boolean) => {
      const game = makeGame(
        { p1: { hand: [tasty.id], runes: Array<string>(2).fill(rune.id) } },
        defs,
      );
      game.play(tasty.id);
      const asked = game.state.pendingDecision;
      if (asked === null) {
        return namedIn(game, "p1", "base", tasty.id).map((id) => game.state.cards[id]!.exhausted);
      }
      expect(asked).toMatchObject({ kind: "yesNo", seat: "p1" });
      answer(game, pay);
      return namedIn(game, "p1", "base", tasty.id).map((id) => game.state.cards[id]!.exhausted);
    };
    expect(run(false)).toEqual([true]);
    expect(run(true)).toEqual([false]);
  });

  it("has no other keywords on the board", () => {
    const game = makeGame({ p1: { base: [tasty.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", tasty.id);
    expect(
      keywordsOfCard(game, unit!)
        .map(({ id }) => id)
        .sort(),
    ).toEqual(["accelerate", "deathknell"]);
  });
});
