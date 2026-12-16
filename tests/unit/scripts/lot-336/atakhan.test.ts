import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  setPool,
  settle,
  type Game,
} from "./helpers";

const atakhan = def("Atakhan");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");

const stake: CardDefinition = {
  id: "stake-test",
  name: "Stake Test",
  type: "unit",
  domains: ["order"],
  energyCost: 2,
  powerCost: ["order"],
  might: 2,
  tags: [],
};

const defs = defsOf(atakhan, poro, sergeant, stake);

function payCost(paid: boolean, withUnit = true): Game {
  const game = makeGame(
    {
      p1: { hand: [atakhan.id], base: withUnit ? [stake.id] : [] },
    },
    defs,
  );
  setPool(game, 10, { order: 3 });
  game.play(atakhan.id);
  if (withUnit) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(paid);
  }
  resolveAll(game);
  return game;
}

describe("Atakhan: kill a friendly unit as an additional cost for a discount; when I attack, the defender must kill one of their units here.", () => {
  it("is registered with Ganking, the discount cost and the attack trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Atakhan")).toBe(true);
    expect(CARD_SCRIPTS["Atakhan"]!.keywords).toEqual([{ id: "ganking" }]);
    expect(CARD_SCRIPTS["Atakhan"]!.additionalCosts).toMatchObject([
      {
        id: "kill",
        optional: true,
        cost: { kill: { filter: { type: "unit", controller: "friendly" } } },
      },
    ]);
    expect(CARD_SCRIPTS["Atakhan"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
    });
  });

  it("pays [1] less per Energy and [order] less per Power of the killed unit", () => {
    const game = payCost(true);
    expect(game.state.runePools.p1.energy).toBe(2);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(1);
    expect(namedIn(game, "p1", "base", atakhan.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", stake.id)).toHaveLength(1);
  });

  it("does not discount when declined or when there is no friendly unit to kill", () => {
    const declined = payCost(false);
    expect(declined.state.runePools.p1.energy).toBe(0);
    expect(declined.state.runePools.p1.power.order ?? 0).toBe(0);
    expect(namedIn(declined, "p1", "base", stake.id)).toHaveLength(1);

    const none = payCost(true, false);
    expect(none.state.pendingDecision).toBeNull();
    expect(none.state.runePools.p1.energy).toBe(0);
    expect(none.state.runePools.p1.power.order ?? 0).toBe(0);
  });

  it("makes the defender choose and kill one of their units at the attacked battlefield", () => {
    const game = makeGame(
      { p1: { base: [atakhan.id] }, p2: { base: [poro.id, sergeant.id] } },
      defs,
    );
    const [attacker] = namedIn(game, "p1", "base", atakhan.id);
    const [enemyA] = namedIn(game, "p2", "base", poro.id);
    const [enemyB] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemyA!, enemyB!]);
    attack(game, [attacker!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    expect([...(game.state.pendingDecision!.options as string[])].sort()).toEqual(
      [enemyA!, enemyB!].sort(),
    );
    game.decide([enemyA!]);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(game.state.cards[enemyB!]).toBeDefined();
  });

  it("does nothing when the defender has no units at the battlefield", () => {
    const game = makeGame({ p1: { base: [atakhan.id] }, p2: { base: [poro.id] } }, defs);
    const [attacker] = namedIn(game, "p1", "base", atakhan.id);
    attack(game, [attacker!]);
    resolveAll(game);
    expect(namedIn(game, "p2", "base", poro.id)).toHaveLength(1);
  });
});
