import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  hasKeyword,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll, type Game } from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const draven = free("Draven - Audacious");
const poro = free("Daring Poro");
const dummy = (id: string, might: number): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
});
const weak = dummy("weak", 1);
const big = dummy("big", 9);
const defs = defsOf(draven, poro, weak, big);

type AssignOption = {
  total: number;
  targets: { id: CardInstanceId; lethalRemaining: number | null }[];
};

function finishCombat(game: Game) {
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision?.kind === "assignCombatDamage") {
      const [option] = decision.options as unknown as AssignOption[];
      game.decide(
        Object.fromEntries(
          option!.targets.map((target) => [target.id, target.lethalRemaining ?? option!.total]),
        ),
      );
      continue;
    }
    if (decision?.kind === "yesNo") {
      game.decide(true);
      continue;
    }
    if (decision?.kind === "chooseObjects") {
      game.decide([decision.options[0] as CardInstanceId]);
      continue;
    }
    if (decision !== null) throw new Error(`Unexpected decision ${decision.kind}`);
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("Combat did not settle");
}

/** p1 attacks with `attacker` at battlefield 0; p2's `defender` is there. */
function attack(game: Game, attacker: CardInstanceId, defender: CardInstanceId) {
  placeAt(game, 0, "p2", [defender]);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [attacker],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  game.apply({ type: "passFocus", seat: "p1" });
  game.apply({ type: "passFocus", seat: "p2" });
}

describe("Draven - Audacious: [Deflect]. The first time I win a combat each turn, you score 1 point. When I die in combat, choose an opponent. They score 1 point.", () => {
  it("is registered with Deflect, the once-per-turn win trigger and the death trigger", () => {
    expect(CARD_SCRIPTS["Draven - Audacious"]!.keywords).toEqual([{ id: "deflect" }]);
    expect(CARD_SCRIPTS["Draven - Audacious"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: { event: "combatEnded", player: "you", filter: { self: true } },
      effect: { kind: "gainPoint", amount: 1 },
    });
    expect(CARD_SCRIPTS["Draven - Audacious"]!.abilities[1]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitKilled", filter: { self: true, inCombat: true } },
      effect: {
        steps: [
          { kind: "choosePlayer", among: "opponent", bind: "opp" },
          { kind: "gainPoint", player: { boundPlayer: { bound: "opp" } }, amount: 1 },
        ],
      },
    });
  });

  it("has Deflect on the unit", () => {
    const game = makeGame({ p1: { base: [draven.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", draven.id);
    expect(hasKeyword(game.state, game.defs, id!, "deflect", providers)).toBe(true);
  });

  it("scores 1 point the first time it wins a combat in a turn, then not again", () => {
    const game = makeGame(
      {
        p1: { base: [draven.id], mainDeck: [] },
        p2: { base: [weak.id, weak.id], mainDeck: [] },
      },
      defs,
    );
    const [dravenId] = namedIn(game, "p1", "base", draven.id);
    const [firstWeak, secondWeak] = namedIn(game, "p2", "base", weak.id);
    attack(game, dravenId!, firstWeak!);
    finishCombat(game);
    expect(namedIn(game, "p2", "trash", weak.id)).toHaveLength(1);
    const firstPoints = game.state.players.p1.points;
    expect(firstPoints).toBe(2);
    expect(game.state.players.p2.points).toBe(0);

    // Stage a second combat with Draven this same turn at the other battlefield.
    const secondField = game.state.battlefields[1]!.card;
    game.edit((draft) => {
      draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter((id) => id !== dravenId);
      draft.players.p1.base.push(dravenId!);
      draft.cards[dravenId!]!.exhausted = false;
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== secondWeak);
      draft.battlefields[1]!.units.push(secondWeak!);
      draft.battlefields[1]!.controller = "p2";
      draft.cards[secondField]!.controller = "p2";
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [dravenId!],
      destination: { kind: "battlefield", id: secondField },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    finishCombat(game);
    expect(namedIn(game, "p2", "trash", weak.id)).toHaveLength(2);
    // Only the Conquer point of the second battlefield: Draven does not score again.
    expect(game.state.players.p1.points).toBe(firstPoints + 1);
  });

  it("does not score when an opponent wins the combat", () => {
    const game = makeGame(
      {
        p1: { base: [draven.id], mainDeck: [] },
        p2: { base: [big.id], mainDeck: [] },
      },
      defs,
    );
    const [dravenId] = namedIn(game, "p1", "base", draven.id);
    const [bigId] = namedIn(game, "p2", "base", big.id);
    attack(game, dravenId!, bigId!);
    finishCombat(game);
    // Draven died in combat: the opponent scores 1 point, not its controller.
    expect(game.state.players.p1.points).toBe(0);
    expect(game.state.players.p2.points).toBe(1);
  });

  it("gives an opponent 1 point when it dies in combat, but not outside combat", () => {
    const death = makeGame(
      {
        p1: { base: [draven.id], mainDeck: [] },
        p2: { base: [big.id], mainDeck: [] },
      },
      defs,
    );
    const [dravenId] = namedIn(death, "p1", "base", draven.id);
    const [bigId] = namedIn(death, "p2", "base", big.id);
    attack(death, dravenId!, bigId!);
    finishCombat(death);
    expect(namedIn(death, "p1", "trash", draven.id)).toHaveLength(1);
    expect(death.state.players.p2.points).toBe(1);

    const blast: CardDefinition = {
      id: "blast-spell",
      name: "Blast Spell",
      type: "spell",
      domains: ["body"],
      energyCost: 0,
      powerCost: [],
      tags: [],
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy" },
            count: { exact: 1 },
            bind: "target",
          },
          { kind: "deal", target: { bound: "target" }, amount: 10 },
        ],
      },
    };
    const outside = makeGame(
      {
        p1: { base: [draven.id], mainDeck: [] },
        p2: { hand: [blast.id], mainDeck: [] },
      },
      defsOf(draven, poro, blast),
    );
    outside.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
      draft.turn.phase = "main";
      draft.runePools.p2.universal = 1;
      draft.runePools.p2.power.body = 1;
    });
    outside.play(blast.id, { seat: "p2" });
    resolveAll(outside);
    expect(namedIn(outside, "p1", "trash", draven.id)).toHaveLength(1);
    expect(outside.state.players.p2.points).toBe(0);
  });
});
