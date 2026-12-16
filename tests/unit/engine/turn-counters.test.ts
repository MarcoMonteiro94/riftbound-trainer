import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  evaluateCondition,
  type CardDefinition,
  type CardInstanceId,
  type EvalContext,
} from "@/lib/sim/engine";
import { defsOf, makeGame, namedIn, placeAt, type Game } from "../scripts/lot-387/helpers";

const simple = (
  id: string,
  type: CardDefinition["type"],
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type,
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  ...(type === "unit" ? { might: 1 } : {}),
  ...extra,
});

const filler = simple("filler", "unit");
const deck = (n = 8) => Array<string>(n).fill(filler.id);

function drive(
  game: Game,
  picks: { objects?: readonly (readonly string[])[]; modes?: readonly (readonly string[])[] } = {},
) {
  let oi = 0;
  let mi = 0;
  for (let guard = 0; guard < 100; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") game.decide([...(picks.objects?.[oi++] ?? [])]);
      else if (decision.kind === "chooseMode") game.decide([...(picks.modes?.[mi++] ?? ["0"])]);
      else if (decision.kind === "yesNo") game.decide(true);
      else if (decision.kind === "assignCombatDamage") {
        const [option] = decision.options as unknown as {
          total: number;
          targets: { id: CardInstanceId; lethalRemaining: number | null }[];
        }[];
        game.decide(
          Object.fromEntries(
            option!.targets.map((target) => [target.id, target.lethalRemaining ?? option!.total]),
          ),
        );
      } else if (decision.kind === "orderItems") game.decide([...decision.options]);
      else throw new Error(`Unexpected decision ${decision.kind}`);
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

function context(game: Game, source: CardInstanceId | null = null): EvalContext {
  return {
    defs: game.defs,
    rules: DEFAULT_RULES,
    source,
    controller: "p1",
    bindings: {},
  };
}

describe("turnCounters (E12)", () => {
  it("fills every per-turn counter from real intents and resets on the next turn", () => {
    const unit = simple("unit", "unit");
    const unitPlay = simple("unitPlay", "unit");
    const gearPlay = simple("gearPlay", "gear");
    const gear = simple("xpGear", "gear", {
      abilities: [
        {
          id: "gainXp",
          kind: "activated",
          cost: { exhaustSelf: true },
          effect: { kind: "gainXp", amount: 2 },
        },
      ],
    });
    const spell = simple("spell", "spell");
    const powerSpell = simple("powerSpell", "spell", { powerCost: ["chaos"] });
    const loot = simple("loot", "spell", {
      effect: {
        kind: "sequence",
        steps: [
          { kind: "discard", amount: 1, bind: "discarded" },
          { kind: "recycle", target: { bound: "discarded" } },
        ],
      },
    });
    const banishSpell = simple("banishSpell", "spell", {
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "banish", target: { bound: "unit" } },
        ],
      },
    });
    const killer = simple("killer", "unit", { might: 9 });
    const weak = simple("weak", "unit");
    const hidden = simple("hidden", "unit", { keywords: [{ id: "hidden" }] });

    const game = makeGame(
      {
        p1: {
          base: [unit.id, gear.id, killer.id],
          hand: [
            unitPlay.id,
            gearPlay.id,
            spell.id,
            powerSpell.id,
            loot.id,
            banishSpell.id,
            hidden.id,
            filler.id,
          ],
          mainDeck: deck(),
        },
        p2: { base: [weak.id], mainDeck: deck() },
      },
      defsOf(
        unit,
        unitPlay,
        gearPlay,
        gear,
        spell,
        powerSpell,
        loot,
        banishSpell,
        killer,
        weak,
        hidden,
        filler,
      ),
    );
    game.edit((draft) => {
      draft.runePools.p1.power.chaos = 1;
      draft.runePools.p1.universal = 1;
      const bf = draft.battlefields[0]!;
      const own = draft.players.p1.base.find((id) => draft.cards[id]!.defId === unit.id)!;
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== own);
      bf.units.push(own);
      bf.controller = "p1";
      draft.cards[bf.card]!.controller = "p1";
    });

    // Cards by type (unit, gear, spell) and spells.
    game.play(unitPlay.id);
    game.play(gearPlay.id);
    game.play(spell.id);
    drive(game);
    expect(game.state.turnCounters.cardPlayed.p1).toMatchObject({
      total: 3,
      unit: 1,
      gear: 1,
      spell: 1,
      nonTokenUnit: 1,
      nonTokenGear: 1,
    });

    // Power spent on a spell.
    game.play(powerSpell.id);
    drive(game);
    expect(game.state.turnCounters.powerSpent.p1).toBe(1);
    expect(game.state.turnCounters.powerSpentOnSpells.p1).toBe(1);

    // Discard + recycle.
    const [fodder] = namedIn(game, "p1", "hand", filler.id);
    game.play(loot.id);
    drive(game, { objects: [[fodder!]] });
    expect(game.state.turnCounters.discarded.p1).toBe(1);
    expect(game.state.turnCounters.recycled.p1).toBe(1);

    // Target choice + banish.
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    game.play(banishSpell.id);
    drive(game, { objects: [[enemy!]] });
    expect(game.state.turnCounters.targeted.p1).toHaveLength(1);
    expect(game.state.turnCounters.targeted.p1[0]).toMatchObject({
      target: enemy,
      type: "unit",
      controller: "p2",
      sourceType: "spell",
      sourceCardType: "spell",
    });
    expect(game.state.turnCounters.banished.p1).toBe(1);

    // XP from an activated ability.
    const [gearId] = namedIn(game, "p1", "base", gear.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gearId!,
      abilityId: "gainXp",
    });
    drive(game);
    expect(game.state.turnCounters.xpGained.p1).toBe(2);

    // Hide (paying [A] from the pool).
    const [hiddenId] = namedIn(game, "p1", "hand", hidden.id);
    const [keep] = namedIn(game, "p1", "base", unit.id);
    void keep;
    game.apply({
      type: "hide",
      seat: "p1",
      cardId: hiddenId!,
      battlefieldId: game.state.battlefields[0]!.card,
    });
    expect(game.state.turnCounters.hidden.p1).toBe(1);

    // Move.
    const [killerId] = namedIn(game, "p1", "base", killer.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [killerId!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    expect(game.state.turnCounters.moved.p1).toBe(1);

    // Turn reset.
    game.apply({ type: "endTurn", seat: "p1" });
    expect(game.state.turn.turnPlayer).toBe("p2");
    expect(game.state.turnCounters.cardPlayed.p1.total).toBe(0);
    expect(game.state.turnCounters.discarded.p1).toBe(0);
    expect(game.state.turnCounters.recycled.p1).toBe(0);
    expect(game.state.turnCounters.banished.p1).toBe(0);
    expect(game.state.turnCounters.xpGained.p1).toBe(0);
    expect(game.state.turnCounters.hidden.p1).toBe(0);
    expect(game.state.turnCounters.moved.p1).toBe(0);
    expect(game.state.turnCounters.energySpent.p1).toBe(0);
    expect(game.state.turnCounters.powerSpent.p1).toBe(0);
  });

  it("counts a Combat start/end and the death in it", () => {
    const big = simple("big", "unit", { might: 9 });
    const weak = simple("weak", "unit", { might: 1 });
    const game = makeGame(
      {
        p1: { base: [big.id], mainDeck: deck() },
        p2: { base: [weak.id], mainDeck: deck() },
      },
      defsOf(big, weak, filler),
    );
    const [bigId] = namedIn(game, "p1", "base", big.id);
    const [weakId] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [weakId!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [bigId!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    drive(game);
    expect(game.state.turnCounters.combatStarted.p1).toBe(1);
    expect(game.state.turnCounters.combatEnded.p1).toBe(1);
    expect(game.state.turnCounters.unitDied.p2).toBe(1);
  });

  it("evaluates firstTime for the first occurrence only", () => {
    const unit = simple("unit", "unit");
    const game = makeGame(
      { p1: { hand: [unit.id, unit.id], mainDeck: deck() }, p2: { mainDeck: deck() } },
      defsOf(unit, filler),
    );
    const first = {
      kind: "firstTime",
      event: "cardPlayed",
      whose: "you",
      perTurn: "turn",
    } as const;
    expect(evaluateCondition(game.state, first, context(game))).toBe(false);
    game.play(unit.id);
    expect(evaluateCondition(game.state, first, context(game))).toBe(true);
    game.play(unit.id);
    expect(evaluateCondition(game.state, first, context(game))).toBe(false);
  });
});
