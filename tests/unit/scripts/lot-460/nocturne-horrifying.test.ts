import { describe, expect, it } from "vitest";
import { hashState, projectState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  passUntilDecision,
  resolveAll,
  setPool,
} from "./helpers";

const nocturne = def("Nocturne - Horrifying");
const poro = free("Daring Poro");
const gust = free("Gust");

const LOOK_THREE: CardDefinition = {
  id: "look-three",
  name: "Look Three",
  type: "spell",
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const LOOK_SCRIPT = {
  name: "Look Three",
  abilities: [],
  effect: { kind: "look", amount: 3, bind: "looked" },
};
const defs = defsOf(nocturne, poro, gust, LOOK_THREE);

function stage(deck: readonly string[], power: "chaos" | "fury" = "chaos") {
  const game = makeGame(
    {
      p1: { hand: [LOOK_THREE.id], mainDeck: deck },
      p2: { mainDeck: Array<string>(5).fill(gust.id) },
    },
    defs,
    [LOOK_SCRIPT],
  );
  if (power === "chaos") setPool(game, 0, { chaos: 1 });
  else setPool(game, 0, { fury: 1 });
  return game;
}

describe("Nocturne - Horrifying: when you look at cards from the top of your deck and see me, you may play me for [rainbow].", () => {
  it("is registered with Ganking and the Main Deck look trigger", () => {
    expect(CARD_SCRIPTS["Nocturne - Horrifying"]!.keywords).toEqual([{ id: "ganking" }]);
    expect(CARD_SCRIPTS["Nocturne - Horrifying"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      zone: "mainDeck",
      trigger: { event: "looked", filter: { self: true }, player: "you" },
      optional: true,
      effect: {
        kind: "playCardFrom",
        from: "mainDeck",
        filter: { in: { bound: "it" } },
        cost: { replaceBase: { power: ["A"] } },
        location: "chosen",
      },
    });
  });

  it("does not trigger when Nocturne is not among the looked cards", () => {
    const game = stage([poro.id, gust.id, poro.id, gust.id, gust.id]);
    game.play(LOOK_THREE.id);
    passUntilDecision(game);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(namedIn(game, "p1", "base", nocturne.id)).toHaveLength(0);
  });

  it("triggers on a look, keeps the deck hidden from the opponent, and may play Nocturne for any domain", () => {
    const game = stage([poro.id, nocturne.id, gust.id, poro.id, gust.id]);
    game.play(LOOK_THREE.id);
    passUntilDecision(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    const opponent = projectState(game.state, "p2");
    expect(JSON.stringify(opponent)).not.toContain(nocturne.id);
    game.decide(true);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseLocation") return "base";
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", nocturne.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(4);
    expect(game.state.runePools.p1.power.chaos).toBe(0);
  });

  it("declining leaves Nocturne in the deck and keeps the Power", () => {
    const game = stage([poro.id, nocturne.id, gust.id, poro.id, gust.id], "fury");
    game.play(LOOK_THREE.id);
    passUntilDecision(game);
    game.decide(false);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", nocturne.id)).toHaveLength(0);
    expect(game.state.players.p1.mainDeck[1]).toBe(
      game.state.players.p1.mainDeck.find((id) => game.state.cards[id]!.defId === nocturne.id),
    );
    expect(game.state.runePools.p1.power.fury).toBe(1);
  });

  it("cannot pay without Power: accepting leaves Nocturne in the deck", () => {
    const game = stage([poro.id, nocturne.id, gust.id, poro.id, gust.id]);
    game.edit((draft) => {
      draft.runePools.p1.power = { calm: 0, fury: 0, mind: 0, body: 0, chaos: 0, order: 0 };
    });
    game.play(LOOK_THREE.id);
    passUntilDecision(game);
    game.decide(true);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", nocturne.id)).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
  });

  it("is deterministic across replays", () => {
    const run = () => {
      const game = stage([poro.id, nocturne.id, gust.id, poro.id, gust.id]);
      game.play(LOOK_THREE.id);
      passUntilDecision(game);
      game.decide(true);
      driveWith(game, (decision) => {
        if (decision.kind === "chooseLocation") return "base";
        throw new Error(`Unexpected decision ${decision.kind}`);
      });
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
