import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import {
  assertConservation,
  DEFAULT_RULES,
  getMight,
  hashState,
  moveCard,
  type CardDefinition,
  type CardInstanceId,
  type GameState,
  type Step,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { costSchema, stepSchema } from "@/lib/sim/scripts/schema";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "../lot-317/helpers";

const providers = DEFAULT_RULES.effectProviders;

function unit(id: string, might = 2): CardDefinition {
  return {
    ...free("Daring Poro"),
    id,
    name: id,
    might,
  };
}

function drain(game: Game, pick: (decision: NonNullable<GameState["pendingDecision"]>) => unknown) {
  for (let guard = 0; guard < 80; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      game.decide(pick(decision));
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

const bellows = def("Bellows Breath");
const prize = free("Prize of Progress");
const zeroDrive = free("The Zero Drive");

const killUnit: CardDefinition = {
  id: "kill-unit",
  name: "Kill Unit",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "victim",
      },
      { kind: "kill", target: { bound: "victim" } },
    ],
  } as Step,
};

const drawGear: CardDefinition = {
  id: "draw-gear",
  name: "Draw Gear",
  type: "gear",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  abilities: [
    {
      id: "add",
      kind: "activated",
      cost: {},
      effect: { kind: "add", energy: 1 },
    },
  ],
};

const activateGear: CardDefinition = {
  ...drawGear,
  id: "activate-unit",
  name: "Activate Unit",
  type: "unit",
  might: 2,
};

describe("issue #406: DSL gaps from SFD/calm+mind lot 5", () => {
  it("accepts atLocationOf filters and banishSelf costs in the schemas", () => {
    expect(
      stepSchema.safeParse({
        kind: "choose",
        filter: { type: "unit", atLocationOf: { bound: "first" } },
        count: { exact: 1 },
        bind: "other",
      }).success,
    ).toBe(true);
    expect(costSchema.safeParse({ energy: 3, power: ["mind"], banishSelf: true }).success).toBe(
      true,
    );
    expect(costSchema.safeParse({ banishSelf: false }).success).toBe(false);
  });

  it("registers Bellows Breath, Prize of Progress and The Zero Drive as Trainer-ready", () => {
    for (const name of ["Bellows Breath", "Prize of Progress", "The Zero Drive"]) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
    const zero = findCatalogCard("The Zero Drive")!;
    expect(zero.rulesText).toContain("+2 :rb_might:");
    expect(zero.rulesText.some((line) => line.startsWith("[Deathknell]"))).toBe(true);
    expect(zero.printedKeywords).toEqual(
      expect.arrayContaining([{ name: "Equip" }, { name: "Deathknell" }]),
    );
  });

  describe("Bellows Breath: Deal 1 to up to three units at the same location", () => {
    const a = unit("a-unit", 5);
    const b = unit("b-unit", 5);
    const c = unit("c-unit", 5);
    const d = unit("d-unit", 5);
    const e = unit("e-unit", 5);
    const defs = defsOf(bellows, a, b, c, d, e);

    function setup() {
      const game = makeGame(
        {
          p1: { hand: [bellows.id], base: [a.id, b.id] },
          p2: { base: [c.id, d.id, e.id] },
        },
        defs,
      );
      const [aId] = namedIn(game, "p1", "base", a.id);
      const [bId] = namedIn(game, "p1", "base", b.id);
      const [cId] = namedIn(game, "p2", "base", c.id);
      const [dId] = namedIn(game, "p2", "base", d.id);
      const [eId] = namedIn(game, "p2", "base", e.id);
      placeAt(game, 0, "p1", [aId!, bId!, cId!]);
      placeAt(game, 1, "p2", [dId!]);
      game.edit((draft) => {
        draft.runePools.p1.energy = 5;
        draft.runePools.p1.power.mind = 5;
      });
      return { game, aId: aId!, bId: bId!, cId: cId!, dId: dId!, eId: eId! };
    }

    function targets(game: Game, first: CardInstanceId, others: CardInstanceId[]) {
      game.play(bellows.id);
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
      game.decide([first]);
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
      game.decide(others);
    }

    it("offers only units at the same location as the first target, up to two more", () => {
      const { game, aId, bId, cId, dId, eId } = setup();
      game.play(bellows.id);
      expect([...optionsOf(game)].sort()).toEqual([aId, bId, cId, dId, eId].sort());
      game.decide([aId]);
      expect([...optionsOf(game)].sort()).toEqual([bId, cId].sort());
      game.decide([bId, cId]);
      expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
      game.decide(false);
      resolveAll(game);
      for (const id of [aId, bId, cId]) expect(game.state.cards[id]!.damage).toBe(1);
      for (const id of [dId, eId]) expect(game.state.cards[id]!.damage).toBe(0);
      assertConservation(game.state);
    });

    it("also works at a Base, and takes a single target with no second choice", () => {
      const game = makeGame({ p1: { hand: [bellows.id], base: [a.id] } }, defs);
      const [only] = namedIn(game, "p1", "base", a.id);
      game.edit((draft) => {
        draft.runePools.p1.energy = 5;
        draft.runePools.p1.power.mind = 5;
      });
      game.play(bellows.id);
      // The only target is taken without a decision (355.10.d.2); no second choice.
      expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
      game.decide(false);
      resolveAll(game);
      expect(game.state.cards[only!]!.damage).toBe(1);
    });

    it("repeats the effect when the optional Repeat cost is paid", () => {
      const { game, aId, bId, dId } = setup();
      targets(game, aId, [bId]);
      expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
      game.decide(true);
      game.passBoth();
      // The repeated execution makes its choices again (820.2).
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
      game.decide([aId]);
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
      game.decide([bId]);
      drain(game, () => false);
      expect(game.state.cards[aId]!.damage).toBe(2);
      expect(game.state.cards[bId]!.damage).toBe(2);
      expect(game.state.cards[dId]!.damage).toBe(0);
      assertConservation(game.state);
    });

    it("cannot be played with no unit on the board", () => {
      const game = makeGame({ p1: { hand: [bellows.id] } }, defs);
      game.edit((draft) => {
        draft.runePools.p1.energy = 5;
        draft.runePools.p1.power.mind = 5;
      });
      expect(rejectionOf(() => game.play(bellows.id)).code).toBe("no_legal_targets");
    });

    it("is deterministic", () => {
      const run = () => {
        const { game, aId, bId } = setup();
        targets(game, aId, [bId]);
        game.decide(false);
        resolveAll(game);
        return hashState(game.state);
      };
      expect(run()).toBe(run());
    });
  });

  describe("Prize of Progress: When you use an activated ability of a gear", () => {
    const defs = defsOf(prize, drawGear, activateGear);

    function setup() {
      const game = makeGame(
        {
          p1: { base: [prize.id, drawGear.id, activateGear.id] },
          p2: { base: [drawGear.id] },
        },
        defs,
      );
      return game;
    }

    const mightOfPrize = (game: Game, id: CardInstanceId) =>
      getMight(game.state, game.defs, id, providers);

    it("gives me +1 Might this turn when I activate a gear's ability", () => {
      const game = setup();
      const [prizeId] = namedIn(game, "p1", "base", prize.id);
      const [gearId] = namedIn(game, "p1", "base", drawGear.id);
      expect(mightOfPrize(game, prizeId!)).toBe(3);
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: gearId!,
        abilityId: "add",
      });
      resolveAll(game);
      expect(mightOfPrize(game, prizeId!)).toBe(4);
      game.apply({ type: "endTurn", seat: "p1" });
      drain(game, () => false);
      expect(mightOfPrize(game, prizeId!)).toBe(3);
    });

    it("does not trigger on a unit's activated ability", () => {
      const game = setup();
      const [prizeId] = namedIn(game, "p1", "base", prize.id);
      const [unitId] = namedIn(game, "p1", "base", activateGear.id);
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: unitId!,
        abilityId: "add",
      });
      resolveAll(game);
      expect(mightOfPrize(game, prizeId!)).toBe(3);
    });

    it("does not trigger when the opponent uses a gear's activated ability", () => {
      const game = setup();
      const [prizeId] = namedIn(game, "p1", "base", prize.id);
      const [enemyGear] = namedIn(game, "p2", "base", drawGear.id);
      game.edit((draft) => {
        draft.turn.turnPlayer = "p2";
        draft.turn.phase = "main";
        draft.chain.priority = "p2";
      });
      game.apply({
        type: "activateAbility",
        seat: "p2",
        sourceId: enemyGear!,
        abilityId: "add",
      });
      resolveAll(game);
      expect(mightOfPrize(game, prizeId!)).toBe(3);
    });
  });

  describe("The Zero Drive: +2 Might while attached, Deathknell banish, play linked units", () => {
    const victim = unit("victim", 3);
    const second = unit("second", 2);
    const stray = unit("stray", 2);
    const defs = defsOf(zeroDrive, victim, second, stray, killUnit);

    function setup() {
      const game = makeGame(
        {
          p1: {
            base: [zeroDrive.id, victim.id, second.id, stray.id],
            hand: [killUnit.id, killUnit.id],
            mainDeck: [],
          },
          p2: { mainDeck: [] },
        },
        defs,
      );
      const [gearId] = namedIn(game, "p1", "base", zeroDrive.id);
      const [victimId] = namedIn(game, "p1", "base", victim.id);
      const [secondId] = namedIn(game, "p1", "base", second.id);
      game.edit((draft) => {
        draft.runePools.p1.energy = 20;
        draft.runePools.p1.power.mind = 20;
      });
      return { game, gearId: gearId!, victimId: victimId!, secondId: secondId! };
    }

    function equip(game: Game, gearId: CardInstanceId, targetId: CardInstanceId) {
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: gearId,
        abilityId: "kw:equip:0",
      });
      if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([targetId]);
      resolveAll(game);
    }

    function killAndResolve(game: Game, targetId: CardInstanceId) {
      const [spellId] = namedIn(game, "p1", "hand", killUnit.id);
      game.apply({ type: "playCard", seat: "p1", cardId: spellId! });
      if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([targetId]);
      resolveAll(game);
    }

    it("adds +2 Might while attached and its rules ability is inactive while attached", () => {
      const { game, gearId, victimId } = setup();
      equip(game, gearId, victimId);
      expect(game.state.cards[gearId]!.attachedTo).toBe(victimId);
      expect(getMight(game.state, game.defs, victimId, providers)).toBe(5);
      expect(
        rejectionOf(() =>
          game.apply({
            type: "activateAbility",
            seat: "p1",
            sourceId: gearId,
            abilityId: "playBanishedUnits",
          }),
        ).code,
      ).toBe("unknown_ability");
    });

    it("banishes the equipped unit on death, linked to this, and plays it ignoring its cost", () => {
      const { game, gearId, victimId } = setup();
      equip(game, gearId, victimId);
      killAndResolve(game, victimId);
      expect(namedIn(game, "p1", "banishment", victim.id)).toHaveLength(1);
      expect(namedIn(game, "p1", "trash", victim.id)).toHaveLength(0);
      expect(game.state.cards[gearId]!.attachedTo).toBeUndefined();
      // Cost: 3 Energy, 1 mind Power and Banish this.
      game.edit((draft) => {
        draft.runePools.p1.energy = 3;
        draft.runePools.p1.power.mind = 1;
      });
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: gearId,
        abilityId: "playBanishedUnits",
      });
      resolveAll(game);
      expect(namedIn(game, "p1", "base", victim.id)).toHaveLength(1);
      expect(namedIn(game, "p1", "banishment", victim.id)).toHaveLength(0);
      expect(namedIn(game, "p1", "banishment", zeroDrive.id)).toHaveLength(1);
      expect(game.state.runePools.p1.energy).toBe(0);
      expect(game.state.runePools.p1.power.mind).toBe(0);
      assertConservation(game.state);
    });

    it("plays every linked unit and never a unit banished by something else", () => {
      const { game, gearId, victimId, secondId } = setup();
      equip(game, gearId, victimId);
      killAndResolve(game, victimId);
      equip(game, gearId, secondId);
      killAndResolve(game, secondId);
      // An unrelated unit in the same Banishment (398).
      const [strayId] = namedIn(game, "p1", "base", stray.id);
      game.edit((draft) => {
        moveCard(draft, strayId!, { zone: "banishment", seat: "p1" });
        draft.runePools.p1.energy = 3;
        draft.runePools.p1.power.mind = 1;
      });
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: gearId,
        abilityId: "playBanishedUnits",
      });
      // Two linked units: the player chooses which one is played first.
      drain(game, (decision) => {
        if (decision.kind !== "chooseObjects") throw new Error(decision.kind);
        return [optionsOf(game)[0]!];
      });
      expect(namedIn(game, "p1", "base", victim.id)).toHaveLength(1);
      expect(namedIn(game, "p1", "base", second.id)).toHaveLength(1);
      expect(namedIn(game, "p1", "banishment", stray.id)).toHaveLength(1);
      assertConservation(game.state);
    });

    it("does nothing when no unit was banished with it, and replays deterministically", () => {
      const run = () => {
        const { game, gearId } = setup();
        game.edit((draft) => {
          draft.runePools.p1.energy = 3;
          draft.runePools.p1.power.mind = 1;
        });
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gearId,
          abilityId: "playBanishedUnits",
        });
        resolveAll(game);
        expect(namedIn(game, "p1", "base", victim.id)).toHaveLength(1);
        expect(namedIn(game, "p1", "banishment", zeroDrive.id)).toHaveLength(1);
        return hashState(game.state);
      };
      expect(run()).toBe(run());
    });

    it("cannot be activated when attached or without its cost", () => {
      const { game, gearId, victimId } = setup();
      equip(game, gearId, victimId);
      expect(
        rejectionOf(() =>
          game.apply({
            type: "activateAbility",
            seat: "p1",
            sourceId: gearId,
            abilityId: "playBanishedUnits",
          }),
        ).code,
      ).toBe("unknown_ability");
      const secondGame = setup();
      secondGame.game.edit((draft) => {
        draft.runePools.p1.energy = 0;
        draft.runePools.p1.power.mind = 0;
      });
      expect(
        rejectionOf(() =>
          secondGame.game.apply({
            type: "activateAbility",
            seat: "p1",
            sourceId: secondGame.gearId,
            abilityId: "playBanishedUnits",
          }),
        ).code,
      ).toBe("cannot_pay_cost");
    });
  });
});
