import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  spellDef,
  unitDef,
  type Game,
} from "./helpers";

const unyielding = free("Unyielding Spirit");
const ping = spellDef("ping", {
  kind: "sequence",
  steps: [
    { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
    { kind: "deal", target: { bound: "unit" }, amount: 2 },
  ],
});
const abilitySource = unitDef("abilitySource", 1, {
  abilities: [
    {
      id: "ping",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: { kind: "deal", target: { type: "unit", controller: "enemy" }, amount: 2 },
    },
  ],
});
const triggerUnit = unitDef("triggerUnit", 1, {
  abilities: [
    {
      id: "onPlayPing",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "deal", target: { type: "unit", controller: "enemy" }, amount: 2 },
    },
  ],
});
const attacker = unitDef("attacker", 5);
const defender = unitDef("defender", 5);
const target = unitDef("target", 5);
const defs = defsOf(unyielding, ping, abilitySource, triggerUnit, attacker, defender, target);

function runCombat(game: Game) {
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects")
        game.decide([...(decision.options as string[]).slice(0, 1)]);
      else if (decision.kind === "yesNo") game.decide(true);
      else if (decision.kind === "assignCombatDamage") game.decide({});
      else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    const focus = game.state.showdown?.focus;
    if (focus !== undefined && focus !== null) {
      game.apply({ type: "passFocus", seat: focus });
      continue;
    }
    return;
  }
  throw new Error("The combat did not settle");
}

describe("Unyielding Spirit: [Reaction]. Prevent all spell and ability damage this turn.", () => {
  it("is registered as a Reaction with a global spell/ability prevent", () => {
    expect(CARD_SCRIPTS["Unyielding Spirit"]!.keywords).toEqual([{ id: "reaction" }]);
    expect(CARD_SCRIPTS["Unyielding Spirit"]!.effect).toMatchObject({
      kind: "prevent",
      all: true,
      amount: "all",
      sourceType: "spellOrAbility",
      excludeCombat: true,
      duration: "thisTurn",
    });
  });

  it("prevents spell damage to every unit this turn", () => {
    const game = makeGame(
      {
        p1: { hand: [unyielding.id, ping.id, ping.id], base: [target.id] },
        p2: { base: [target.id] },
      },
      defs,
    );
    const [own] = namedIn(game, "p1", "base", target.id);
    const [enemy] = namedIn(game, "p2", "base", target.id);
    game.play(unyielding.id);
    resolveAll(game);
    for (const chosen of [own!, enemy!]) {
      game.play(ping.id);
      if (game.state.pendingDecision) game.decide([chosen]);
      resolveAll(game);
    }
    expect(game.state.cards[own!]!.damage).toBe(0);
    expect(game.state.cards[enemy!]!.damage).toBe(0);

    const without = makeGame({ p1: { hand: [ping.id], base: [target.id] } }, defs);
    const [unit] = namedIn(without, "p1", "base", target.id);
    without.play(ping.id);
    if (without.state.pendingDecision) without.decide([unit!]);
    resolveAll(without);
    expect(without.state.cards[unit!]!.damage).toBe(2);
  });

  it("prevents damage from activated and triggered abilities", () => {
    const activated = makeGame(
      {
        p1: { hand: [unyielding.id], base: [abilitySource.id] },
        p2: { base: [target.id] },
      },
      defs,
    );
    const [source] = namedIn(activated, "p1", "base", abilitySource.id);
    const [victim] = namedIn(activated, "p2", "base", target.id);
    activated.play(unyielding.id);
    resolveAll(activated);
    activated.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: source!,
      abilityId: "ping",
    });
    resolveAll(activated);
    expect(activated.state.cards[victim!]!.damage).toBe(0);

    const triggered = makeGame(
      {
        p1: { hand: [unyielding.id, triggerUnit.id] },
        p2: { base: [target.id] },
      },
      defs,
    );
    const [victim2] = namedIn(triggered, "p2", "base", target.id);
    triggered.play(unyielding.id);
    resolveAll(triggered);
    triggered.play(triggerUnit.id);
    resolveAll(triggered);
    expect(triggered.state.cards[victim2!]!.damage).toBe(0);

    const plain = makeGame({ p1: { hand: [triggerUnit.id] }, p2: { base: [target.id] } }, defs);
    const [victim3] = namedIn(plain, "p2", "base", target.id);
    plain.play(triggerUnit.id);
    resolveAll(plain);
    expect(plain.state.cards[victim3!]!.damage).toBe(2);
  });

  it("does not prevent combat damage", () => {
    const game = makeGame(
      {
        p1: { hand: [unyielding.id], base: [attacker.id] },
        p2: { base: [defender.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", attacker.id);
    const [enemy] = namedIn(game, "p2", "base", defender.id);
    game.play(unyielding.id);
    resolveAll(game);
    placeAt(game, 0, "p2", [enemy!]);
    attack(game, [unit!]);
    resolveAll(game);
    runCombat(game);
    expect(game.state.battlefields[0]!.units).toHaveLength(0);
    expect(game.state.players.p1.trash.map((id) => game.state.cards[id]?.defId)).toContain(
      "attacker",
    );
    expect(game.state.players.p2.trash.map((id) => game.state.cards[id]?.defId)).toContain(
      "defender",
    );
  });
});
