import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const breach = free("Temporal Breach");
const expensive = def("Vanguard Sergeant");
const gear = free("Long Sword");
const defs = defsOf(breach, expensive, gear);

function cast(game: Game) {
  setPool(game, 0);
  game.play(breach.id);
  resolveAll(game);
}

describe("Temporal Breach: [Hidden]. Banish a unit, then its owner plays it to the same location, ignoring its cost.", () => {
  it("is registered with Hidden and the banish-then-play sequence", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Temporal Breach")).toBe(true);
    expect(CARD_SCRIPTS["Temporal Breach"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(CARD_SCRIPTS["Temporal Breach"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, bind: "unit" },
        { kind: "banish", bind: "banished", bindLocation: "unitLocation" },
        {
          kind: "if",
          condition: { kind: "bound", bound: "banished" },
          then: {
            kind: "playCardFrom",
            from: "banishment",
            who: { ownerOf: { bound: "banished" } },
            actor: { ownerOf: { bound: "banished" } },
            cost: { ignore: { all: true } },
            location: { boundLocation: "unitLocation", force: true },
          },
        },
      ],
    });
  });

  it("banishes an enemy unit and its owner plays it to the same Base ignoring its cost", () => {
    const game = makeGame({ p1: { hand: [breach.id] }, p2: { base: [expensive.id] } }, defs);
    const [oldId] = namedIn(game, "p2", "base", expensive.id);
    cast(game);
    expect(namedIn(game, "p2", "base", expensive.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", expensive.id)).not.toContain(oldId);
    expect(namedIn(game, "p2", "banishment", expensive.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "base", expensive.id)).toHaveLength(0);
    const [newId] = namedIn(game, "p2", "base", expensive.id);
    expect(game.state.cards[newId!]!.owner).toBe("p2");
    expect(game.state.cards[newId!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("plays it back to the same battlefield even when its owner does not control it", () => {
    const game = makeGame(
      { p1: { hand: [breach.id] }, p2: { base: [expensive.id], mainDeck: [gear.id] } },
      defs,
    );
    const [unitId] = namedIn(game, "p2", "base", expensive.id);
    placeAt(game, 0, "p1", [unitId!]);
    const battlefield = field(game, 0).card;
    cast(game);
    expect(field(game, 0).units.some((id) => game.state.cards[id]?.defId === expensive.id)).toBe(
      true,
    );
    expect(namedIn(game, "p2", "banishment", expensive.id)).toHaveLength(0);
    expect(game.state.cards[battlefield]!.defId).toBeDefined();
  });

  it("banishing a token ends the effect without error (the token ceases to exist, 186.1)", () => {
    const game = makeGame({ p1: { hand: [breach.id] }, p2: { base: [expensive.id] } }, defs);
    const [token] = namedIn(game, "p2", "base", expensive.id);
    game.edit((draft) => {
      draft.cards[token!]!.token = true;
    });
    expect(() => cast(game)).not.toThrow();
    expect(namedIn(game, "p2", "base", expensive.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "banishment", expensive.id)).toHaveLength(0);
    expect(game.state.cards[token!]).toBeUndefined();
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("rejects when there is no unit to banish", () => {
    const game = makeGame({ p1: { hand: [breach.id] }, p2: { base: [gear.id] } }, defs);
    expect(rejectionOf(() => cast(game)).code).toBe("no_legal_targets");
    expect(namedIn(game, "p1", "hand", breach.id)).toHaveLength(1);
  });
});
