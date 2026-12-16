import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  driveWith,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  setPool,
} from "./helpers";

const ambessa = free("Ambessa - Respected and Feared");
const poro = free("Daring Poro");
const big: CardDefinition = {
  id: "big-8",
  name: "Big Eight",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 8,
  tags: [],
};
const defs = defsOf(ambessa, poro, big);

function empoweredAttack(enemyDefId = poro.id) {
  const game = makeGame({ p1: { base: [ambessa.id] }, p2: { base: [enemyDefId] } }, defs);
  const [unit] = namedIn(game, "p1", "base", ambessa.id);
  const [enemy] = namedIn(game, "p2", "base", enemyDefId);
  placeAt(game, 0, "p2", [enemy!]);
  setPool(game, 1, { order: 2 });
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: unit!,
    abilityId: "kw:empower:0",
  });
  resolveAll(game);
  expect(game.state.cards[unit!]!.empowered).toBe(true);
  attack(game, [unit!]);
  driveWith(game, (decision) => {
    if (decision.kind !== "chooseObjects") throw new Error(`Unexpected ${decision.kind}`);
    const options = decision.options as readonly string[];
    return [options.includes(enemy!) ? enemy! : options[0]!];
  });
  return { game, unit: unit!, enemy: enemy! };
}

describe("Ambessa - Respected and Feared: [Empower] [1][order][order]. [Empowered][>] I have [Assault 2]. [Empowered][>] When I attack, kill an enemy unit here with less Might than me.", () => {
  it("is registered with Empower, the Empowered Assault 2 and the Empowered attack kill", () => {
    expect(CARD_SCRIPTS["Ambessa - Respected and Feared"]!.keywords).toMatchObject([
      { id: "empower", value: { energy: 1, power: ["order", "order"] } },
      { id: "empowered" },
      { id: "empowered" },
    ]);
    expect(CARD_SCRIPTS["Ambessa - Respected and Feared"]!.keywords?.[1]).toMatchObject({
      ability: { kind: "passive" },
    });
    expect(CARD_SCRIPTS["Ambessa - Respected and Feared"]!.keywords?.[2]).toMatchObject({
      ability: { kind: "triggered", trigger: { event: "combatStarted", role: "attacker" } },
    });
  });

  it("has Assault 2 and kills an enemy unit here with less Might than her when Empowered and attacking", () => {
    const { game, unit, enemy } = empoweredAttack();
    expect(mightOf(game, unit)).toBe(7);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(game.state.cards[enemy]).toBeUndefined();
  });

  it("does not kill when the enemy unit is not at the attacked battlefield", () => {
    const game = makeGame({ p1: { base: [ambessa.id] }, p2: { base: [poro.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", ambessa.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    game.edit((draft) => {
      draft.cards[unit!]!.empowered = true;
    });
    attack(game, [unit!]);
    resolveAll(game);
    expect(namedIn(game, "p2", "base", poro.id)).toHaveLength(1);
    expect(game.state.cards[enemy!]).toBeDefined();
  });

  it("does not kill an enemy with equal or greater Might and does nothing when not Empowered", () => {
    const { game, enemy } = empoweredAttack(big.id);
    resolveAll(game);
    expect(game.state.cards[enemy]).toBeDefined();
    expect(namedIn(game, "p2", "base", big.id)).toHaveLength(0);

    const plain = makeGame({ p1: { base: [ambessa.id] }, p2: { base: [poro.id] } }, defs);
    const [unit] = namedIn(plain, "p1", "base", ambessa.id);
    const [prey] = namedIn(plain, "p2", "base", poro.id);
    placeAt(plain, 0, "p2", [prey!]);
    attack(plain, [unit!]);
    resolveAll(plain);
    expect(mightOf(plain, unit!)).toBe(5);
    expect(plain.state.cards[prey!]).toBeDefined();
  });

  it("rejects Empower without two order Runes", () => {
    const game = makeGame({ p1: { base: [ambessa.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", ambessa.id);
    setPool(game, 1, { order: 1 });
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: unit!,
          abilityId: "kw:empower:0",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });
});
