import { describe, expect, it } from "vitest";
import { legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  type Game,
} from "./helpers";

const cruiser = free("Sky Cruiser");
const gear = free("Hunter's Machete");
const poro = free("Daring Poro");
const base = free("Vanguard Sergeant");
const tough = { ...base, id: "tough", name: "tough", might: 8 };
const defs = defsOf(cruiser, gear, poro, tough);

function activate(game: Game) {
  const [source] = namedIn(game, "p1", "base", cruiser.id);
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: source!,
    abilityId: "discardGearDealFour",
  });
}

function stage() {
  const game = makeGame(
    {
      p1: { base: [cruiser.id], hand: [gear.id], mainDeck: [poro.id] },
      p2: { base: [tough.id, tough.id] },
    },
    defs,
  );
  const [unit] = namedIn(game, "p1", "base", cruiser.id);
  const [discard] = namedIn(game, "p1", "hand", gear.id);
  const [atField, atBase] = namedIn(game, "p2", "base", tough.id);
  placeAt(game, 0, "p2", [atField!]);
  game.edit((draft) => void (draft.runePools.p1.energy = 1));
  return { game, unit: unit!, discard: discard!, atField: atField!, atBase: atBase! };
}

describe("Sky Cruiser: Discard a gear, [1], [E]: Deal 4 to a unit at a battlefield.", () => {
  it("is registered with the discard, energy, exhaust cost and the deal ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sky Cruiser")).toBe(true);
    expect(CARD_SCRIPTS["Sky Cruiser"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { discard: { count: 1, filter: { type: "gear" } }, energy: 1, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit", location: "battlefield" }, bind: "target" },
          { kind: "deal", target: { bound: "target" }, amount: 4 },
        ],
      },
    });
  });

  it("discards a gear, pays [1], exhausts itself and deals 4 to a unit at a battlefield", () => {
    const { game, unit, discard, atField, atBase } = stage();
    const intent = legalIntents(game.state, "p1", game.defs).find(
      (candidate) =>
        candidate.type === "activateAbility" &&
        candidate.sourceId === unit &&
        candidate.abilityId === "discardGearDealFour",
    );
    expect(intent).toBeDefined();
    game.apply(intent!);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly string[];
        if (options.includes(discard)) {
          expect(options).toEqual([discard]);
          return [discard];
        }
        expect(options).toEqual([atField]);
        expect(options).not.toContain(atBase);
        return [atField];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", gear.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[unit]!.exhausted).toBe(true);
    expect(game.state.cards[atField]!.damage).toBe(4);
    expect(game.state.cards[atBase]!.damage).toBe(0);
  });

  it("rejects the activation without a gear, without [1], or without a unit at a battlefield", () => {
    const noGear = makeGame({ p1: { base: [cruiser.id] }, p2: { base: [tough.id] } }, defs);
    const [noGearUnit] = namedIn(noGear, "p1", "base", cruiser.id);
    const [enemy] = namedIn(noGear, "p2", "base", tough.id);
    placeAt(noGear, 0, "p2", [enemy!]);
    noGear.edit((draft) => void (draft.runePools.p1.energy = 1));
    expect(rejectionOf(() => activate(noGear)).code).toBe("cannot_pay_cost");
    expect(namedIn(noGear, "p1", "base", cruiser.id)).toContain(noGearUnit);

    const noEnergy = stage();
    noEnergy.game.edit((draft) => void (draft.runePools.p1.energy = 0));
    expect(rejectionOf(() => activate(noEnergy.game)).code).toBe("cannot_pay_cost");

    const noTarget = stage();
    const fieldUnit = noTarget.game.state.battlefields[0]!.units[0]!;
    noTarget.game.edit((draft) => {
      draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter((id) => id !== fieldUnit);
      draft.players.p2.base.push(fieldUnit);
    });
    expect(rejectionOf(() => activate(noTarget.game)).code).toBe("no_legal_targets");
  });
});
