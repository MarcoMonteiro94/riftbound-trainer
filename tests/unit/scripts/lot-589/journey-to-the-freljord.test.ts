import { describe, expect, it } from "vitest";
import { assertConservation, hashState, projectState } from "@/lib/sim/engine";
import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import { defsOf, driveWith, free, makeGame, namedIn, resolveAll } from "./helpers";
import { unitDef } from "../lot-351/helpers";

const journey = free("Journey to the Freljord");
const legend: CardDefinition = {
  id: "lot589-legend",
  name: "lot589-legend",
  type: "legend",
  domains: ["body", "order"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const mighty = unitDef("lot589-mighty", 6, { domains: ["body"] });
const small = unitDef("lot589-small", 3, { domains: ["body"] });
const offDomain = unitDef("lot589-off-domain", 6, { domains: ["fury"] });
const colorless = unitDef("lot589-colorless", 7, { domains: [] });
const defs = defsOf(journey, legend, mighty, small, offDomain, colorless);

function stage() {
  return makeGame(
    {
      p1: {
        hand: [journey.id],
        legend: legend.id,
        collection: [mighty.id, small.id, offDomain.id, colorless.id],
      },
      p2: { collection: [mighty.id] },
    },
    defs,
  );
}

describe("Journey to the Freljord: reveal a Mighty unit from your collection within your Domains", () => {
  it("offers only Mighty units within the Legend's Domains (colorless fits)", () => {
    const game = stage();
    game.play(journey.id);
    game.passBoth();
    const decision = game.state.pendingDecision!;
    expect(decision.kind).toBe("chooseObjects");
    const names = (decision.options as CardInstanceId[])
      .map((id) => game.state.cards[id]!.defId)
      .sort();
    expect(names).toEqual([colorless.id, mighty.id]);
  });

  it("reveals the chosen unit and puts it into the hand", () => {
    const game = stage();
    const [target] = namedIn(game, "p1", "collection" as never, mighty.id);
    game.play(journey.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [target!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    const hand = game.state.players.p1.hand.map((id) => game.state.cards[id]!.defId);
    expect(hand).toEqual([mighty.id]);
    expect(game.state.players.p1.collection).toHaveLength(3);
    assertConservation(game.state);
  });

  it("does nothing when the collection holds no Mighty unit within the Domains", () => {
    const game = makeGame(
      { p1: { hand: [journey.id], legend: legend.id, collection: [small.id, offDomain.id] } },
      defs,
    );
    game.play(journey.id);
    driveWith(game, (decision) => {
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(game.state.players.p1.collection).toHaveLength(2);
  });

  it("keeps the collection private: the opponent's view has neither the list nor the cards", () => {
    const game = stage();
    const own = projectState(game.state, "p1");
    const other = projectState(game.state, "p2");
    expect(own.players.p1.collection).toHaveLength(4);
    expect(other.players.p1.collection).toBeUndefined();
    for (const id of game.state.players.p1.collection ?? []) {
      expect(other.cards[id]).toBeUndefined();
    }
    expect(other.players.p2.collection).toHaveLength(1);
    expect(own.players.p2.collection).toBeUndefined();
  });

  it("replays to the same state", () => {
    const game = stage();
    expect(hashState(game.state)).toBe(hashState(stage().state));
  });
});
