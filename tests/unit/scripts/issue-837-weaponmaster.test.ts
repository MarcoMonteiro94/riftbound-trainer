import { describe, expect, it } from "vitest";
import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  rune,
  setPool,
  settle,
} from "./lot-349/helpers";

const adept = free("Sentinel Adept");
const longSword = free("Long Sword");
const skyfall = free("Skyfall of Areion");
const nazuman = free("Nazuman Ntofo");

const doubleFury: CardDefinition = {
  id: "test-double-fury",
  name: "Test Double Fury",
  type: "gear",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: ["Equipment"],
  keywords: [{ id: "equip", value: { power: ["fury", "fury"] } }],
};

function weaponmasterTurn(
  gear: CardDefinition,
  pool?: (game: ReturnType<typeof makeGame>) => void,
) {
  const game = makeGame(
    { p1: { base: [gear.id], hand: [adept.id] }, p2: {} },
    defsOf(adept, longSword, skyfall, nazuman, rune, gear),
  );
  if (pool) pool(game);
  game.play(adept.id);
  settle(game);
  const [gearId] = namedIn(game, "p1", "base", gear.id);
  return { game, gearId: gearId! };
}

function attach(game: ReturnType<typeof makeGame>, gearId: CardInstanceId) {
  const decision = game.state.pendingDecision;
  expect(decision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
  const options = decision?.kind === "chooseObjects" ? decision.options : [];
  expect(options).toContain(gearId);
  game.decide([gearId]);
  resolveAll(game);
  const [unit] = namedIn(game, "p1", "base", adept.id);
  expect(game.state.cards[gearId]!.attachedTo).toBe(unit);
}

/**
 * #837 / 821.1.c: Weaponmaster pays the Equip cost reduced by [A] — one Power
 * of any domain — including a specific-domain Power such as Long Sword's
 * [fury], and the payable Equipment filter uses that reduced cost.
 */
describe("Weaponmaster reduces the Equip cost by one Power (#837)", () => {
  it("attaches a one-Power Equipment for free (Long Sword, Equip [fury])", () => {
    const { game, gearId } = weaponmasterTurn(longSword);
    attach(game, gearId);
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(0);
  });

  it("offers the Equipment whose reduced cost is 0 even with nothing to pay it", () => {
    const { game, gearId } = weaponmasterTurn(longSword);
    attach(game, gearId);
  });

  it("reduces only the Power: Skyfall of Areion still costs 1 Energy", () => {
    const { game, gearId } = weaponmasterTurn(skyfall, (game) => setPool(game, 1, {}));
    attach(game, gearId);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("does not offer Skyfall of Areion with no Energy (only payable with the reduction)", () => {
    const { game } = weaponmasterTurn(skyfall);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
  });

  it("does not reduce an Equip cost with no Power (Nazuman Ntofo, Equip [1])", () => {
    const { game } = weaponmasterTurn(nazuman);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
  });

  it("still pays Nazuman Ntofo's 1 Energy in full", () => {
    const { game, gearId } = weaponmasterTurn(nazuman, (game) => setPool(game, 1, {}));
    attach(game, gearId);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("removes only one Power from a multi-Power Equip cost", () => {
    const { game } = weaponmasterTurn(doubleFury);
    // [fury][fury] reduced by one Power leaves [fury], which the empty pool cannot pay.
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
  });
});
