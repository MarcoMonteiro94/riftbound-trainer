import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, orderRune, resolveAll, type Game } from "./helpers";

const dignitary = free("Black Rose Dignitary");
const sergeant = free("Vanguard Sergeant");
const vengeance = free("Vengeance");
const defs = defsOf(dignitary, sergeant, vengeance, orderRune);
const providers = DEFAULT_RULES.effectProviders;

function killWith(game: Game, target: string) {
  game.play(vengeance.id);
  if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target]);
  resolveAll(game);
}

describe("Black Rose Dignitary: [Assault]. [Deathknell][>] Channel 1 rune exhausted.", () => {
  it("is registered with Assault and the Deathknell channel", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Black Rose Dignitary")).toBe(true);
    expect(CARD_SCRIPTS["Black Rose Dignitary"]!.keywords?.map(({ id }) => id)).toEqual([
      "assault",
      "deathknell",
    ]);
    expect(CARD_SCRIPTS["Black Rose Dignitary"]!.keywords?.[1]).toMatchObject({
      ability: {
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: { kind: "channel", amount: 1, exhausted: true },
      },
    });
  });

  it("has Assault on the board and channels 1 exhausted rune when it dies", () => {
    const game = makeGame(
      {
        p1: { base: [dignitary.id], hand: [vengeance.id], runeDeck: [orderRune.id] },
        p2: {},
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", dignitary.id);
    expect(
      keywordsOf(game.state, game.defs, unit!, providers).some(({ id }) => id === "assault"),
    ).toBe(true);
    killWith(game, unit!);
    expect(namedIn(game, "p1", "trash", dignitary.id)).toHaveLength(1);
    const runes = namedIn(game, "p1", "base", orderRune.id);
    expect(runes).toHaveLength(1);
    expect(game.state.cards[runes[0]!]!.exhausted).toBe(true);
    expect(game.state.players.p1.runeDeck).toHaveLength(0);
  });

  it("does not channel when another unit dies", () => {
    const game = makeGame(
      {
        p1: { base: [dignitary.id, sergeant.id], hand: [vengeance.id], runeDeck: [orderRune.id] },
        p2: {},
      },
      defs,
    );
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    killWith(game, other!);
    expect(namedIn(game, "p1", "base", dignitary.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", orderRune.id)).toHaveLength(0);
  });
});
