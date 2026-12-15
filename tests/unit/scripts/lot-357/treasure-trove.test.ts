import { describe, expect, it } from "vitest";
import { hashState, type CardDefinition, type Step } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  type Game,
} from "../lot-315/helpers";

const trove = free("Treasure Trove");
const gust = free("Gust");
const rune = def("Calm Rune");

const spell = (id: string, effect: Step): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect,
});

const bounce = spell("bounce", {
  kind: "returnToHand",
  target: { type: "gear", controller: "friendly" },
});
const banish = spell("banish", {
  kind: "banish",
  target: { type: "gear", controller: "friendly" },
});
const recycle = spell("recycle", {
  kind: "recycle",
  target: { type: "gear", controller: "friendly" },
});
const defs = defsOf(trove, gust, rune, bounce, banish, recycle);

const exhaustedRunes = (game: Game) =>
  game.state.players.p1.base.filter(
    (id) => game.state.cards[id]!.defId === rune.id && game.state.cards[id]!.exhausted,
  );

function withTrove(hand: readonly string[] = []) {
  return makeGame(
    {
      p1: {
        base: [trove.id],
        hand: [...hand],
        mainDeck: Array<string>(4).fill(gust.id),
        runeDeck: Array<string>(2).fill(rune.id),
      },
    },
    defs,
  );
}

describe("Treasure Trove: When this leaves the board, draw 1 and channel 1 rune exhausted.", () => {
  it("is registered with the leave-board trigger and the kill-self ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Treasure Trove")).toBe(true);
    expect(CARD_SCRIPTS["Treasure Trove"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "leftBoard", filter: { self: true } },
    });
    expect(CARD_SCRIPTS["Treasure Trove"]!.abilities[1]).toMatchObject({
      kind: "activated",
      cost: { power: ["chaos"], exhaustSelf: true },
      effect: { kind: "kill", target: "self" },
    });
  });

  it("draws 1 and channels 1 exhausted rune when killed by its own ability", () => {
    const game = withTrove();
    const [troveId] = namedIn(game, "p1", "base", trove.id);
    game.edit((draft) => {
      draft.runePools.p1.power.chaos = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: troveId!,
      abilityId: "killSelf",
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", trove.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(exhaustedRunes(game)).toHaveLength(1);
    expect(game.state.players.p1.runeDeck).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(3);
    expect(game.state.runePools.p1.power.chaos).toBe(0);
  });

  it("triggers when returned to hand", () => {
    const game = withTrove([bounce.id]);
    game.play(bounce.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", trove.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(exhaustedRunes(game)).toHaveLength(1);
  });

  it("triggers when banished", () => {
    const game = withTrove([banish.id]);
    game.play(banish.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", trove.id)).toHaveLength(0);
    expect(game.state.players.p1.banishment).toHaveLength(1);
    expect(game.state.cards[game.state.players.p1.banishment[0]!]!.defId).toBe(trove.id);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(exhaustedRunes(game)).toHaveLength(1);
  });

  it("triggers when recycled to the deck", () => {
    const game = withTrove([recycle.id]);
    game.play(recycle.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", trove.id)).toHaveLength(0);
    const deck = game.state.players.p1.mainDeck;
    expect(game.state.cards[deck.at(-1)!]!.defId).toBe(trove.id);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(exhaustedRunes(game)).toHaveLength(1);
  });

  it("cannot activate killSelf without the chaos Power", () => {
    const game = withTrove();
    const [troveId] = namedIn(game, "p1", "base", trove.id);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: troveId!,
          abilityId: "killSelf",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });

  it("cannot activate killSelf when exhausted", () => {
    const game = withTrove();
    const [troveId] = namedIn(game, "p1", "base", trove.id);
    game.edit((draft) => {
      draft.cards[troveId!]!.exhausted = true;
      draft.runePools.p1.power.chaos = 1;
    });
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: troveId!,
          abilityId: "killSelf",
        }),
      ).code,
    ).toBe("card_exhausted");
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = withTrove();
      const [troveId] = namedIn(game, "p1", "base", trove.id);
      game.edit((draft) => {
        draft.runePools.p1.power.chaos = 1;
      });
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: troveId!,
        abilityId: "killSelf",
      });
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
