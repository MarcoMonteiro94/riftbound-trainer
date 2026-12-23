/**
 * #1405: "banish one, then play it": the chosen card is banished first, so a
 * play that cannot happen leaves it in Banishment (not drawn, recycled or on
 * top of the deck).
 */

import { describe, expect, it } from "vitest";
import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import {
  attack,
  becomeField,
  conquerWith,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  settle,
} from "./helpers";

const pricey: CardDefinition = {
  ...free("Daring Poro"),
  id: "pricey",
  name: "Pricey",
  energyCost: 9,
};
const poro = free("Daring Poro");
const gust = free("Gust");
const sergeant = free("Vanguard Sergeant");

function drain(game: ReturnType<typeof makeGame>) {
  for (let guard = 0; guard < 120; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "yesNo") game.decide(decision.options.includes(true));
      else if (decision.kind === "chooseLocation") game.decide(decision.options[0] as string);
      else if (decision.kind === "orderItems") game.decide([...(decision.options as string[])]);
      else {
        const options = decision.options as readonly CardInstanceId[];
        const wanted = options.find((id) => game.state.cards[id]!.defId === pricey.id);
        game.decide([wanted ?? options[0]!]);
      }
      continue;
    }
    if (game.state.chain.items.length === 0) return;
    game.passBoth();
  }
  throw new Error("The chain did not settle");
}

describe("banish, then play", () => {
  it("Void Rush draws only what was not banished", () => {
    const rush = free("Void Rush");
    const game = makeGame(
      { p1: { hand: [rush.id], mainDeck: [pricey.id, gust.id, gust.id] }, p2: {} },
      defsOf(rush, pricey, gust),
    );
    game.play(rush.id);
    drain(game);
    expect(namedIn(game, "p1", "banishment", pricey.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", pricey.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("Promising Future leaves an unpayable card banished, not on top of the deck", () => {
    const future = free("Promising Future");
    const powered: CardDefinition = { ...pricey, energyCost: 0, powerCost: ["fury"] };
    const game = makeGame(
      {
        p1: { hand: [future.id], mainDeck: [powered.id, gust.id, gust.id] },
        p2: { mainDeck: [gust.id, gust.id] },
      },
      defsOf(future, powered, gust),
    );
    game.play(future.id);
    drain(game);
    expect(namedIn(game, "p1", "banishment", pricey.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "mainDeck", pricey.id)).toHaveLength(0);
  });

  it("Promising Future: each player plays their own banished card", () => {
    const future = free("Promising Future");
    const game = makeGame(
      {
        p1: { hand: [future.id], mainDeck: [poro.id] },
        p2: { mainDeck: [sergeant.id] },
      },
      defsOf(future, poro, sergeant),
    );
    game.play(future.id);
    drain(game);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", sergeant.id)).toHaveLength(1);
  });

  it("Rek'Sai - Swarm Queen banishes the card it cannot pay", () => {
    const queen = free("Rek'Sai - Swarm Queen");
    const game = makeGame(
      {
        p1: { base: [queen.id], mainDeck: [pricey.id, gust.id, gust.id] },
        p2: { base: [sergeant.id], mainDeck: [gust.id] },
      },
      defsOf(queen, pricey, gust, sergeant),
    );
    const [attacker] = namedIn(game, "p1", "base", queen.id);
    placeAt(game, 0, "p2", namedIn(game, "p2", "base", sergeant.id));
    attack(game, [attacker!]);
    settle(game);
    drain(game);
    expect(namedIn(game, "p1", "banishment", pricey.id)).toHaveLength(1);
  });

  it("Rek'sai - Void Burrower banishes the card it cannot pay", () => {
    const burrower = def("Rek'sai - Void Burrower");
    const game = makeGame(
      {
        p1: { legend: burrower.id, base: [sergeant.id], mainDeck: [pricey.id, gust.id, gust.id] },
        p2: { mainDeck: [gust.id] },
      },
      defsOf(burrower, pricey, gust, sergeant),
    );
    becomeField(game, 0, "Vanguard Sergeant", null);
    conquerWith(game, namedIn(game, "p1", "base", sergeant.id));
    settle(game);
    drain(game);
    expect(namedIn(game, "p1", "banishment", pricey.id)).toHaveLength(1);
  });

  it("Dazzling Aurora banishes the unit before playing it", () => {
    const aurora = free("Dazzling Aurora");
    const game = makeGame(
      { p1: { base: [aurora.id], mainDeck: [poro.id, gust.id] }, p2: { mainDeck: [gust.id] } },
      defsOf(aurora, poro, gust),
    );
    const events = [...game.apply({ type: "endTurn", seat: "p1" }).events];
    for (let guard = 0; guard < 20 && game.state.chain.items.length > 0; guard += 1) {
      const seat = game.state.chain.priority!;
      events.push(...game.apply({ type: "passPriority", seat }).events);
    }
    expect(events.map((event) => event.kind)).toContain("banished");
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
  });
});
