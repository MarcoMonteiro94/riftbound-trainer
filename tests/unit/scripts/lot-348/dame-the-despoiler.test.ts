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

const dame = free("Dame the Despoiler");
const giant: CardDefinition = {
  id: "giant-8",
  name: "Giant Eight",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 8,
  tags: [],
};
const defs = defsOf(dame, giant);

function empoweredAttack(withGiant = true) {
  const game = makeGame(
    { p1: { base: [dame.id] }, p2: withGiant ? { base: [giant.id] } : {} },
    defs,
  );
  const [unit] = namedIn(game, "p1", "base", dame.id);
  const [enemy] = namedIn(game, "p2", "base", giant.id);
  if (withGiant) placeAt(game, 0, "p2", [enemy!]);
  setPool(game, 5, { body: 1 });
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: unit!,
    abilityId: "kw:empower:0",
  });
  resolveAll(game);
  expect(game.state.cards[unit!]!.empowered).toBe(true);
  attack(game, [unit!]);
  if (withGiant) {
    driveWith(game, (decision) => {
      if (decision.kind !== "chooseObjects") throw new Error(`Unexpected ${decision.kind}`);
      const options = decision.options as readonly string[];
      expect(options).toContain(enemy!);
      return [enemy!];
    });
  } else {
    resolveAll(game);
  }
  return { game, unit: unit!, enemy: enemy! };
}

describe("Dame the Despoiler: [Empower] [5][body]. [Empowered][>] When I attack or defend, choose a unit here. Increase my Might to its Might this turn, then give me +1 Might this turn.", () => {
  it("is registered with Empower and the Empowered attack and defend triggers", () => {
    expect(CARD_SCRIPTS["Dame the Despoiler"]!.keywords).toMatchObject([
      { id: "empower", value: { energy: 5, power: ["body"] } },
      { id: "empowered" },
      { id: "empowered" },
    ]);
    expect(CARD_SCRIPTS["Dame the Despoiler"]!.keywords?.[1]).toMatchObject({
      ability: { kind: "triggered", trigger: { event: "combatStarted", role: "attacker" } },
    });
    expect(CARD_SCRIPTS["Dame the Despoiler"]!.keywords?.[2]).toMatchObject({
      ability: { kind: "triggered", trigger: { event: "combatStarted", role: "defender" } },
    });
  });

  it("raises her Might to the chosen unit's Might, then gives +1 Might this turn", () => {
    const { game, unit } = empoweredAttack();
    resolveAll(game);
    expect(mightOf(game, unit)).toBe(9);
  });

  it("does not trigger when not Empowered", () => {
    const game = makeGame({ p1: { base: [dame.id] }, p2: { base: [giant.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", dame.id);
    const [enemy] = namedIn(game, "p2", "base", giant.id);
    placeAt(game, 0, "p2", [enemy!]);
    attack(game, [unit!]);
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(5);
  });

  it("triggers when defending too", () => {
    const game = makeGame({ p1: { base: [dame.id] }, p2: { base: [giant.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", dame.id);
    const [enemy] = namedIn(game, "p2", "base", giant.id);
    placeAt(game, 0, "p1", [unit!]);
    game.edit((draft) => {
      draft.cards[unit!]!.empowered = true;
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.apply({
      type: "standardMove",
      seat: "p2",
      unitIds: [enemy!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    driveWith(game, (decision) => {
      if (decision.kind !== "chooseObjects") throw new Error(`Unexpected ${decision.kind}`);
      const options = decision.options as readonly string[];
      expect(options).toContain(enemy!);
      return [enemy!];
    });
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(9);
  });

  it("rejects Empower without the body Rune", () => {
    const game = makeGame({ p1: { base: [dame.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", dame.id);
    setPool(game, 5);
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
