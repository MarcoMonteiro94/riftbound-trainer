import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  setPool,
  unitDef,
  type Game,
} from "./helpers";

const ezreal = free("Ezreal - Dashing");
const wall = unitDef("wall", 10);
const softWall = unitDef("softWall", 4);
const ally = unitDef("ally", 2);
const defs = defsOf(ezreal, wall, softWall, ally);

function resolveChain(game: Game, pick: (options: readonly string[]) => string = (o) => o[0]!) {
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") {
        game.decide([pick(decision.options as string[])]);
      } else if (decision.kind === "chooseLocation") {
        game.decide((decision.options as string[])[0]!);
      } else if (decision.kind === "yesNo") {
        game.decide(true);
      } else {
        throw new Error(`Unexpected decision ${decision.kind}`);
      }
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The chain did not settle");
}

function passCombatFocus(game: Game) {
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) return decision;
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    const focus = game.state.showdown?.focus;
    if (focus === undefined || focus === null) return null;
    game.apply({ type: "passFocus", seat: focus });
  }
  return game.state.pendingDecision;
}

describe("Ezreal - Dashing: combat trigger, no combat damage, Action move to base.", () => {
  it("is registered with the trigger, the no-combat-damage restriction and the Action ability", () => {
    expect(CARD_SCRIPTS["Ezreal - Dashing"]!.abilities).toMatchObject([
      { kind: "triggered", trigger: { event: "combatStarted", filter: { self: true } } },
      {
        kind: "passive",
        effects: [{ affects: "self", op: { kind: "restriction", action: "dealCombatDamage" } }],
      },
      {
        id: "moveToBase",
        kind: "activated",
        keywords: [{ id: "action" }],
        cost: { power: ["mind"] },
        effect: { kind: "move", units: "self", to: "base" },
      },
    ]);
  });

  it("deals damage equal to his Might to an enemy unit here when he attacks", () => {
    const game = makeGame({ p1: { base: [ezreal.id] }, p2: { base: [wall.id] } }, defs);
    const [attacker] = namedIn(game, "p1", "base", ezreal.id);
    const [defender] = namedIn(game, "p2", "base", wall.id);
    placeAt(game, 0, "p2", [defender!]);
    attack(game, [attacker!]);
    resolveChain(game);
    expect(game.state.cards[defender!]!.damage).toBe(mightOf(game, attacker!));
  });

  it("also triggers when he defends", () => {
    const game = makeGame({ p1: { base: [ezreal.id] }, p2: { base: [wall.id] } }, defs);
    const [defender] = namedIn(game, "p1", "base", ezreal.id);
    const [attacker] = namedIn(game, "p2", "base", wall.id);
    placeAt(game, 0, "p1", [defender!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.apply({
      type: "standardMove",
      seat: "p2",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveChain(game);
    expect(game.state.cards[attacker!]!.damage).toBe(mightOf(game, defender!));
  });

  it("does not include his Might in combat damage; an ally still deals its own Might", () => {
    const game = makeGame(
      { p1: { base: [ezreal.id, ally.id] }, p2: { base: [wall.id, wall.id] } },
      defs,
    );
    const [ezrealId] = namedIn(game, "p1", "base", ezreal.id);
    const [allyId] = namedIn(game, "p1", "base", ally.id);
    const defenders = namedIn(game, "p2", "base", wall.id);
    placeAt(game, 0, "p2", defenders);
    attack(game, [ezrealId!, allyId!]);
    resolveChain(game);
    const decision = passCombatFocus(game);
    expect(decision).toMatchObject({ kind: "assignCombatDamage", seat: "p1" });
    const option = (decision!.options as unknown as { total: number }[])[0]!;
    expect(option.total).toBe(2);
  });

  it("deals no combat damage when he is the only attacker, and can still be targeted by his own trigger", () => {
    const game = makeGame({ p1: { base: [ezreal.id] }, p2: { base: [softWall.id] } }, defs);
    const [ezrealId] = namedIn(game, "p1", "base", ezreal.id);
    const [defender] = namedIn(game, "p2", "base", softWall.id);
    const damage = mightOf(game, ezrealId!);
    placeAt(game, 0, "p2", [defender!]);
    attack(game, [ezrealId!]);
    resolveChain(game);
    expect(game.state.cards[defender!]!.damage).toBe(damage);
    passCombatFocus(game);
    // If Ezreal's Might counted, the 3 damage plus the trigger's 3 would kill the
    // 4-Might defender. It survives, so no combat damage was dealt.
    expect(game.state.battlefields[0]!.units).toContain(defender);
    expect(game.state.players.p2.trash).not.toContain(defender);
  });

  it("moves to his base for one mind Power with the Action ability, and rejects without it", () => {
    const game = makeGame({ p1: { base: [ezreal.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", ezreal.id);
    placeAt(game, 0, "p1", [id!]);
    expect(
      rejectionOf(() =>
        game.apply({ type: "activateAbility", seat: "p1", sourceId: id!, abilityId: "moveToBase" }),
      ).code,
    ).toBe("cannot_pay_cost");
    setPool(game, 0, { mind: 1 });
    game.apply({ type: "activateAbility", seat: "p1", sourceId: id!, abilityId: "moveToBase" });
    resolveAll(game);
    expect(namedIn(game, "p1", "base", ezreal.id)).toContain(id);
    expect(game.state.battlefields[0]!.units).not.toContain(id);
    expect(game.state.runePools.p1.power.mind).toBe(0);
  });
});
