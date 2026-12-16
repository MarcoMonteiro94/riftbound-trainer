import { describe, expect, it } from "vitest";
import { hashState, legalIntents, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  becomeField,
  def,
  defsOf,
  makeGame,
  namedIn,
  resolveAll,
  setPool,
} from "./helpers";

const roost = def("Dragon Roost");
const dragon: CardDefinition = {
  id: "dragon-test",
  name: "Dragon Test",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 4,
  tags: ["Dragon"],
};
const sailor: CardDefinition = {
  id: "sailor-test",
  name: "Sailor Test",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: ["Pirate"],
};
const defs = defsOf(roost, dragon, sailor);

function stage(options: { pay: boolean | null; card?: CardDefinition; seat?: "p1" | "p2" }) {
  const card = options.card ?? dragon;
  const seat = options.seat ?? "p1";
  const game = makeGame({ p1: { hand: [card.id] }, p2: { hand: [card.id] } }, defs);
  becomeField(game, 0, "Dragon Roost", "p2");
  game.edit((draft) => {
    draft.turn.turnPlayer = seat;
    draft.chain.priority = seat;
  });
  setPool(game, 0, options.pay === null ? {} : { body: 2 }, seat);
  game.play(card.id, { seat });
  if (options.pay !== null) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat });
    answer(game, options.pay);
  } else {
    expect(game.state.pendingDecision).toBeNull();
  }
  resolveAll(game);
  return game;
}

describe("Dragon Roost: any player may pay [rainbow][rainbow] as an additional cost to play a Dragon; if they do, they play it to this battlefield.", () => {
  it("is registered with the any-player optional cost that forces the source battlefield", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Dragon Roost")).toBe(true);
    expect(CARD_SCRIPTS["Dragon Roost"]!.abilities).toMatchObject([
      {
        id: "dragonRoostCost",
        kind: "passive",
        effects: [
          {
            affects: { player: "you" },
            op: {
              kind: "modifyCost",
              onlyCards: { type: "unit", tags: ["Dragon"] },
              additional: {
                cost: { power: ["A", "A"] },
                optional: true,
                toSourceBattlefield: true,
              },
            },
          },
          {
            affects: { player: "opponent" },
            op: {
              kind: "modifyCost",
              onlyCards: { type: "unit", tags: ["Dragon"] },
              additional: {
                cost: { power: ["A", "A"] },
                optional: true,
                toSourceBattlefield: true,
              },
            },
          },
        ],
      },
    ]);
  });

  it("paying plays the Dragon to Dragon Roost's battlefield even when choosing the Base", () => {
    const game = stage({ pay: true });
    const played = game.state.battlefields[0]!.units.filter(
      (id) => game.state.cards[id]!.defId === dragon.id,
    );
    expect(played).toHaveLength(1);
    expect(namedIn(game, "p1", "base", dragon.id)).toHaveLength(0);
    expect(game.state.runePools.p1.power.body).toBe(0);
  });

  it("declining plays the Dragon to its normal Location and keeps the Power", () => {
    const game = stage({ pay: false });
    expect(namedIn(game, "p1", "base", dragon.id)).toHaveLength(1);
    expect(game.state.battlefields[0]!.units).toHaveLength(0);
    expect(game.state.runePools.p1.power.body).toBe(2);
  });

  it("does not offer the cost when it cannot be paid and does not apply to non-Dragons", () => {
    const noPower = stage({ pay: null });
    expect(namedIn(noPower, "p1", "base", dragon.id)).toHaveLength(1);

    const pirate = stage({ pay: null, card: sailor });
    expect(pirate.state.battlefields[0]!.units).toHaveLength(0);
    expect(namedIn(pirate, "p1", "base", sailor.id)).toHaveLength(1);
  });

  it("any player may pay: the opponent also plays a Dragon to this battlefield", () => {
    const game = stage({ pay: true, seat: "p2" });
    const played = game.state.battlefields[0]!.units.filter(
      (id) => game.state.cards[id]!.defId === dragon.id,
    );
    expect(played).toHaveLength(1);
    expect(game.state.cards[played[0]!]!.controller).toBe("p2");
    expect(game.state.runePools.p2.power.body).toBe(0);
  });

  it("offers Dragon Roost's battlefield only to a Dragon that can pay, and rejects paying-never plays there", () => {
    const game = makeGame({ p1: { hand: [dragon.id, sailor.id] } }, defs);
    becomeField(game, 0, "Dragon Roost", "p2");
    const field = game.state.battlefields[0]!.card;
    setPool(game, 0, { body: 2 });
    const intents = legalIntents(game.state, "p1", game.defs);
    const dragonId = namedIn(game, "p1", "hand", dragon.id)[0]!;
    const sailorId = namedIn(game, "p1", "hand", sailor.id)[0]!;
    const locationsFor = (id: string) =>
      intents
        .filter(
          (intent): intent is Extract<typeof intent, { type: "playCard" }> =>
            intent.type === "playCard" && intent.cardId === id,
        )
        .map((intent) => intent.location);
    expect(locationsFor(dragonId)).toContainEqual({ kind: "battlefield", id: field });
    expect(locationsFor(sailorId)).not.toContainEqual({ kind: "battlefield", id: field });

    // Choosing Dragon Roost and declining the cost is not a legal play there.
    game.play(dragon.id, { location: { kind: "battlefield", id: field } });
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    expect(() => game.decide(false)).toThrow();
    expect(game.state.pendingDecision).not.toBeNull();
  });

  it("is deterministic across replays", () => {
    const run = () => hashState(stage({ pay: true }).state);
    expect(run()).toBe(run());
  });
});
