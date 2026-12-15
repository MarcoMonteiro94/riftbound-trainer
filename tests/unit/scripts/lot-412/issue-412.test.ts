import { describe, expect, it } from "vitest";
import { findCatalogCard, cardRulesSupport, hasRulesScript } from "@/lib/sim/cards";
import {
  DEFAULT_RULES,
  assertConservation,
  getMight,
  hashState,
  legalIntents,
  moveCard,
  type CardDefinition,
  type CardInstanceId,
  type Step,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { objectFilterSchema, replacementFilterSchema, stepSchema } from "@/lib/sim/scripts/schema";
import {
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

const death = free("Death from Below");
const syndra = free("Syndra - Transcendent");
const moonfall = free("Moonfall");
const shadow = free("Shadow");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");

const threeMight: CardDefinition = {
  ...poro,
  id: "three-might-test",
  name: "Three Might Test",
  might: 3,
};

const repeatSpell: CardDefinition = {
  id: "repeat-spell-test",
  name: "Repeat Spell Test",
  type: "spell",
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  keywords: [{ id: "action" }],
  effect: { kind: "gainXp", amount: 1 } as Step,
};

const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

const deathInTrash = (game: Game): CardInstanceId =>
  game.state.players.p1.trash.find((id) => game.state.cards[id]!.defId === death.id)!;

describe("issue #412: DSL gaps", () => {
  it("accepts the new DSL fields and steps in the schemas", () => {
    expect(
      stepSchema.safeParse({
        kind: "grantPlayFrom",
        fromZone: "trash",
        cost: { power: ["A"] },
      }).success,
    ).toBe(true);
    expect(stepSchema.safeParse({ kind: "grantPlayFrom", fromZone: "hand" }).success).toBe(false);
    expect(
      objectFilterSchema.safeParse({ type: "battlefield", occupiedByUnits: "friendly" }).success,
    ).toBe(true);
    expect(objectFilterSchema.safeParse({ inShowdown: true }).success).toBe(true);
    expect(replacementFilterSchema.safeParse({ self: true, playedTo: "battlefield" }).success).toBe(
      true,
    );
    expect(replacementFilterSchema.safeParse({ self: true, playedTo: "here" }).success).toBe(false);
  });

  it("registers the four cards and marks them Trainer-ready", () => {
    for (const name of [
      "Death from Below",
      "Syndra - Transcendent",
      "Moonfall",
      "Shadow",
    ] as const) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  describe("Death from Below: Kill a unit at a battlefield, then maybe play it from the Trash for [A]", () => {
    const defs = defsOf(death, poro, sergeant, threeMight);

    function castOne(target: CardDefinition) {
      const game = makeGame(
        {
          p1: { hand: [death.id] },
          p2: { base: [target.id, poro.id] },
        },
        defs,
      );
      const p2Base = game.state.players.p2.base;
      const victim = p2Base.find((id) => game.state.cards[id]!.defId === target.id)!;
      const extra = p2Base.find((id) => game.state.cards[id]!.defId === poro.id && id !== victim)!;
      placeAt(game, 0, "p2", [victim]);
      game.edit((draft) => {
        draft.runePools.p1.power.fury = 1;
      });
      game.play(death.id);
      if (game.state.pendingDecision !== null) game.decide([victim]);
      resolveAll(game);
      return { game, victim, extra };
    }

    it("kills a unit with 3 Might or less and keeps the permission on the new Trash object", () => {
      const { game, victim, extra } = castOne(threeMight);
      expect(namedIn(game, "p2", "trash", threeMight.id)).toHaveLength(1);
      expect(game.state.cards[victim]).toBeUndefined();
      const card = deathInTrash(game);
      expect(game.state.cards[card]!.grantedPlayFrom).toEqual({
        zone: "trash",
        baseCost: { energy: 0, power: ["A"] },
      });

      // Put another legal target at a battlefield so the spell can be played again.
      placeAt(game, 0, "p2", [extra]);
      expect(
        legalIntents(game.state, "p1", game.defs)
          .filter((intent) => intent.type === "playCard")
          .map((intent) => intent.cardId),
      ).toContain(card);
      const played = game.apply({ type: "playCard", seat: "p1", cardId: card });
      expect(played.events).toContainEqual(
        expect.objectContaining({ kind: "cardPlayed", defId: death.id, playedVia: "permission" }),
      );
      expect(game.state.runePools.p1.power.fury ?? 0).toBe(0);
      expect(game.state.chain.items[0]!.playedVia).toBe("permission");
      resolveAll(game);
      assertConservation(game.state);
    });

    it("still kills a unit with 4 Might but grants no permission to replay it", () => {
      const { game } = castOne(sergeant);
      expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
      const card = deathInTrash(game);
      expect(game.state.cards[card]!.grantedPlayFrom).toBeUndefined();
      expect(
        rejectionOf(() => game.apply({ type: "playCard", seat: "p1", cardId: card })).code,
      ).toBe("invalid_target");
    });

    it("is mandatory to kill even when the unit has 3 Might or less", () => {
      const { game } = castOne(poro);
      expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    });

    it("does not keep the permission after a replay that kills a unit with more than 3 Might", () => {
      const game = makeGame(
        { p1: { hand: [death.id] }, p2: { base: [poro.id, sergeant.id] } },
        defs,
      );
      const [first] = namedIn(game, "p2", "base", poro.id);
      const [big] = namedIn(game, "p2", "base", sergeant.id);
      placeAt(game, 0, "p2", [first!, big!]);
      game.edit((draft) => {
        draft.runePools.p1.power.chaos = 1;
      });
      game.play(death.id);
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
      game.decide([first!]);
      resolveAll(game);
      const card = deathInTrash(game);
      expect(game.state.cards[card]!.grantedPlayFrom).toBeDefined();

      game.apply({ type: "playCard", seat: "p1", cardId: card });
      // `big` is the only legal target left: chosen without a decision.
      resolveAll(game);
      const again = deathInTrash(game);
      expect(again).not.toBe(card);
      expect(game.state.cards[again]!.grantedPlayFrom).toBeUndefined();
      expect(
        rejectionOf(() => game.apply({ type: "playCard", seat: "p1", cardId: again })).code,
      ).toBe("invalid_target");
    });

    it("rejects the play when no unit is at a battlefield", () => {
      const game = makeGame({ p1: { hand: [death.id], base: [poro.id] } }, defs);
      expect(rejectionOf(() => game.play(death.id)).code).toBe("no_legal_targets");
    });

    it("replays deterministically", () => {
      const run = () => {
        const game = makeGame({ p1: { hand: [death.id] }, p2: { base: [poro.id] } }, defs);
        const [victim] = namedIn(game, "p2", "base", poro.id);
        placeAt(game, 0, "p2", [victim!]);
        game.play(death.id);
        resolveAll(game);
        return hashState(game.state);
      };
      expect(run()).toBe(run());
    });
  });

  describe("Syndra - Transcendent: while in a showdown, your spells have Repeat [2][chaos]", () => {
    const defs = defsOf(syndra, repeatSpell, poro);

    function inShowdown(seat: "p1" | "p2" = "p1") {
      const game = makeGame(
        {
          p1: {
            base: [syndra.id],
            hand: seat === "p1" ? [repeatSpell.id] : [],
          },
          p2: { hand: seat === "p2" ? [repeatSpell.id] : [] },
        },
        defs,
      );
      const [syndraId] = namedIn(game, "p1", "base", syndra.id);
      placeAt(game, 0, "p1", [syndraId!]);
      game.edit((draft) => {
        draft.showdown = {
          battlefield: draft.battlefields[0]!.card,
          kind: "nonCombat",
          focus: seat,
          focusPasses: [],
          combat: null,
        };
        draft.chain.priority = seat;
        draft.runePools[seat].energy = 4;
        draft.runePools[seat].power.chaos = 2;
        if (seat === "p2") draft.turn.turnPlayer = "p2";
      });
      return game;
    }

    it("asks Repeat during a Showdown and executes the spell twice when paid", () => {
      const game = inShowdown();
      game.play(repeatSpell.id);
      expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
      game.decide(true);
      expect(game.state.runePools.p1).toMatchObject({ energy: 2, power: { chaos: 1 } });
      resolveAll(game);
      expect(game.state.players.p1.xp ?? 0).toBe(2);
      assertConservation(game.state);
    });

    it("executes once when Repeat is declined", () => {
      const game = inShowdown();
      game.play(repeatSpell.id);
      expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
      game.decide(false);
      expect(game.state.runePools.p1).toMatchObject({ energy: 4, power: { chaos: 2 } });
      resolveAll(game);
      expect(game.state.players.p1.xp ?? 0).toBe(1);
    });

    it("does not grant Repeat outside a Showdown", () => {
      const game = makeGame({ p1: { base: [syndra.id], hand: [repeatSpell.id] } }, defs);
      const [syndraId] = namedIn(game, "p1", "base", syndra.id);
      placeAt(game, 0, "p1", [syndraId!]);
      game.edit((draft) => {
        draft.runePools.p1.energy = 4;
        draft.runePools.p1.power.chaos = 2;
      });
      game.play(repeatSpell.id);
      expect(game.state.pendingDecision).toBeNull();
      resolveAll(game);
      expect(game.state.players.p1.xp ?? 0).toBe(1);
      expect(game.state.runePools.p1).toMatchObject({ energy: 4, power: { chaos: 2 } });
    });

    it("does not grant Repeat when Syndra is not at the Showdown's battlefield", () => {
      const game = makeGame({ p1: { base: [syndra.id], hand: [repeatSpell.id] } }, defs);
      const [syndraId] = namedIn(game, "p1", "base", syndra.id);
      placeAt(game, 1, "p1", [syndraId!]);
      game.edit((draft) => {
        draft.showdown = {
          battlefield: draft.battlefields[0]!.card,
          kind: "nonCombat",
          focus: "p1",
          focusPasses: [],
          combat: null,
        };
        draft.chain.priority = "p1";
        draft.runePools.p1.energy = 4;
        draft.runePools.p1.power.chaos = 2;
      });
      game.play(repeatSpell.id);
      expect(game.state.pendingDecision).toBeNull();
      resolveAll(game);
      expect(game.state.players.p1.xp ?? 0).toBe(1);
    });

    it("does not grant Repeat to the opponent's spells", () => {
      const game = inShowdown("p2");
      game.play(repeatSpell.id, { seat: "p2" });
      expect(game.state.pendingDecision).toBeNull();
      resolveAll(game);
      expect(game.state.players.p2.xp ?? 0).toBe(1);
    });

    it("replays the paid Repeat deterministically", () => {
      const run = () => {
        const game = inShowdown();
        game.play(repeatSpell.id);
        game.decide(true);
        resolveAll(game);
        return hashState(game.state);
      };
      expect(run()).toBe(run());
    });
  });

  describe("Moonfall: choose a battlefield where you have units, move up to one enemy unit there, give -2 Might", () => {
    const defs = defsOf(moonfall, poro, sergeant);

    function setupBothFields() {
      const game = makeGame(
        {
          p1: { hand: [moonfall.id], base: [poro.id, poro.id] },
          p2: { base: [poro.id, sergeant.id, poro.id] },
        },
        defs,
      );
      const [ally0, ally1] = namedIn(game, "p1", "base", poro.id);
      const [enemyHere, enemyBase] = namedIn(game, "p2", "base", poro.id);
      const [big] = namedIn(game, "p2", "base", sergeant.id);
      placeAt(game, 0, "p1", [ally0!]);
      placeAt(game, 1, "p1", [ally1!]);
      placeAt(game, 0, "p1", [enemyHere!]);
      placeAt(game, 1, "p1", [big!]);
      // Keep both battlefields under the opponent's control so the Move does
      // not contest a battlefield p1 controls (that would open a Combat).
      game.edit((draft) => {
        for (const bf of draft.battlefields) {
          bf.controller = "p2";
          draft.cards[bf.card]!.controller = "p2";
        }
      });
      return {
        game,
        ally0: ally0!,
        ally1: ally1!,
        enemyHere: enemyHere!,
        big: big!,
        enemyBase: enemyBase!,
      };
    }

    function setupOnlyFirstQualifies() {
      const game = makeGame(
        {
          p1: { hand: [moonfall.id], base: [poro.id] },
          p2: { base: [sergeant.id, poro.id] },
        },
        defs,
      );
      const [ally] = namedIn(game, "p1", "base", poro.id);
      const [enemyHere] = namedIn(game, "p2", "base", sergeant.id);
      const [enemyAway] = namedIn(game, "p2", "base", poro.id);
      placeAt(game, 0, "p1", [ally!]);
      placeAt(game, 0, "p1", [enemyHere!]);
      placeAt(game, 1, "p2", [enemyAway!]);
      return { game, ally: ally!, enemyHere: enemyHere!, enemyAway: enemyAway! };
    }

    it("offers only battlefields where you have units", () => {
      const { game } = setupBothFields();
      game.play(moonfall.id);
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
      expect([...optionsOf(game)]).toEqual([
        game.state.battlefields[0]!.card,
        game.state.battlefields[1]!.card,
      ]);
    });

    it("does not offer a battlefield where only the opponent has units", () => {
      const { game, enemyHere, enemyAway } = setupOnlyFirstQualifies();
      const field = game.state.battlefields[0]!.card;
      game.play(moonfall.id);
      // The battlefield choice is the only legal one, so the decision is the enemy unit choice.
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
      expect([...optionsOf(game)].sort()).toEqual([enemyHere, enemyAway].sort());
      expect(optionsOf(game)).not.toContain(field);
      game.decide([enemyAway]);
      resolveAll(game);
      expect(game.state.battlefields[0]!.units).toContain(enemyAway);
      expect(game.state.battlefields[1]!.units).not.toContain(enemyAway);
    });

    it("moves the chosen enemy unit there and gives enemy units there -2 Might this turn", () => {
      const { game, ally0, enemyHere, big, enemyBase } = setupBothFields();
      const field0 = game.state.battlefields[0]!.card;
      game.play(moonfall.id);
      expect(optionsOf(game)).toEqual([field0, game.state.battlefields[1]!.card]);
      game.decide([field0]);
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
      expect([...optionsOf(game)].sort()).toEqual([enemyHere, big, enemyBase].sort());
      game.decide([big]);
      resolveAll(game);
      expect(game.state.battlefields[0]!.units).toContain(big);
      expect(game.state.battlefields[1]!.units).not.toContain(big);
      expect(mightOf(game, big)).toBe(2);
      expect(mightOf(game, enemyHere)).toBe(0);
      expect(mightOf(game, ally0)).toBe(2);
      expect(mightOf(game, enemyBase)).toBe(2);
      assertConservation(game.state);
      game.apply({ type: "endTurn", seat: "p1" });
      expect(mightOf(game, enemyHere)).toBe(2);
    });

    it("may move none, still giving enemy units there -2 Might", () => {
      const { game, enemyHere, big, enemyBase } = setupBothFields();
      const field0 = game.state.battlefields[0]!.card;
      game.play(moonfall.id);
      game.decide([field0]);
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
      game.decide([]);
      resolveAll(game);
      expect(game.state.battlefields[1]!.units).toContain(big);
      expect(mightOf(game, big)).toBe(4);
      expect(mightOf(game, enemyHere)).toBe(0);
      expect(mightOf(game, enemyBase)).toBe(2);
    });

    it("rejects an invalid enemy unit choice", () => {
      const { game, ally0 } = setupBothFields();
      const field0 = game.state.battlefields[0]!.card;
      game.play(moonfall.id);
      game.decide([field0]);
      expect(rejectionOf(() => game.decide([ally0])).code).toBe("invalid_intent");
    });

    it("rejects the play when you have no unit at any battlefield", () => {
      const game = makeGame(
        { p1: { hand: [moonfall.id], base: [poro.id] }, p2: { base: [sergeant.id] } },
        defs,
      );
      const [enemy] = namedIn(game, "p2", "base", sergeant.id);
      placeAt(game, 0, "p2", [enemy!]);
      expect(rejectionOf(() => game.play(moonfall.id)).code).toBe("no_legal_targets");
    });
  });

  describe("Shadow: enters ready only when played to a battlefield; Action [1][A], Exhaust: stun an attacker here", () => {
    const defs = defsOf(shadow, poro, sergeant);

    it("is registered with an entrance replacement filtered by playedTo and an Action ability", () => {
      expect(CARD_SCRIPTS["Shadow"]!.abilities).toMatchObject([
        {
          kind: "replacement",
          event: "enterBoard",
          filter: { self: true, playedTo: "battlefield" },
          mode: "as",
          replaceWith: [{ kind: "modifyEntry", exhausted: false }],
        },
        {
          kind: "activated",
          keywords: [{ id: "action" }],
          cost: { energy: 1, power: ["A"], exhaustSelf: true },
          effect: {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit", controller: "enemy", attacking: true, location: "here" },
              },
              { kind: "stun" },
            ],
          },
        },
      ]);
    });

    it("enters ready when played to a battlefield and exhausted when played to the Base", () => {
      const atField = makeGame({ p1: { hand: [shadow.id] } }, defs);
      const field = atField.state.battlefields[0]!.card;
      atField.edit((draft) => {
        draft.battlefields[0]!.controller = "p1";
        draft.cards[field]!.controller = "p1";
      });
      atField.play(shadow.id, { location: { kind: "battlefield", id: field } });
      resolveAll(atField);
      const shadowOnField = atField.state.battlefields[0]!.units.find(
        (id) => atField.state.cards[id]!.defId === shadow.id,
      )!;
      expect(shadowOnField).toBeDefined();
      expect(atField.state.cards[shadowOnField]!.exhausted).toBe(false);

      const atBase = makeGame({ p1: { hand: [shadow.id] } }, defs);
      atBase.play(shadow.id);
      resolveAll(atBase);
      const [shadowAtBase] = namedIn(atBase, "p1", "base", shadow.id);
      expect(atBase.state.cards[shadowAtBase!]!.exhausted).toBe(true);
    });

    function combat() {
      const game = makeGame(
        { p1: { base: [shadow.id] }, p2: { base: [sergeant.id, poro.id, poro.id] } },
        defs,
      );
      const [shadowId] = namedIn(game, "p1", "base", shadow.id);
      const [attacker] = namedIn(game, "p2", "base", sergeant.id);
      const [otherAttacker, away] = namedIn(game, "p2", "base", poro.id);
      placeAt(game, 0, "p1", [shadowId!]);
      game.edit((draft) => {
        moveCard(draft, attacker!, { zone: "battlefield", battlefield: 0, slot: "units" });
        moveCard(draft, otherAttacker!, { zone: "battlefield", battlefield: 0, slot: "units" });
        const field = draft.battlefields[0]!;
        field.controller = "p1";
        field.contestedBy = "p2";
        draft.showdown = {
          battlefield: field.card,
          kind: "combat",
          focus: "p1",
          focusPasses: [],
          combat: {
            attacker: "p2",
            defender: "p1",
            designations: { [attacker!]: "attacker", [otherAttacker!]: "attacker" },
            step: "showdown",
          },
        };
        draft.chain.priority = "p1";
        draft.runePools.p1.energy = 1;
        draft.runePools.p1.power.fury = 1;
      });
      return {
        game,
        shadowId: shadowId!,
        attacker: attacker!,
        otherAttacker: otherAttacker!,
        away: away!,
      };
    }

    it("exhausts itself, pays [1][A] and stuns an enemy attacker here", () => {
      const { game, shadowId, attacker, otherAttacker, away } = combat();
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: shadowId,
        abilityId: "stunAttackerHere",
      });
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
      expect([...optionsOf(game)].sort()).toEqual([attacker, otherAttacker].sort());
      expect(optionsOf(game)).not.toContain(away);
      expect(optionsOf(game)).not.toContain(shadowId);
      game.decide([attacker]);
      resolveAll(game);
      expect(game.state.cards[attacker]!.stunned).toBe(true);
      expect(game.state.cards[otherAttacker]!.stunned).toBeFalsy();
      expect(game.state.cards[away]!.stunned).toBeFalsy();
      expect(game.state.cards[shadowId]!.exhausted).toBe(true);
      expect(game.state.runePools.p1.energy).toBe(0);
      expect(game.state.runePools.p1.power.fury ?? 0).toBe(0);
      assertConservation(game.state);
    });

    it("rejects a target outside the attacking enemy units here", () => {
      const { game, shadowId, away } = combat();
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: shadowId,
        abilityId: "stunAttackerHere",
      });
      expect(rejectionOf(() => game.decide([away])).code).toBe("invalid_intent");
    });

    it("rejects the activation when Shadow is exhausted or lacks the Power", () => {
      const exhausted = combat();
      exhausted.game.edit((draft) => {
        draft.cards[exhausted.shadowId]!.exhausted = true;
      });
      expect(
        rejectionOf(() =>
          exhausted.game.apply({
            type: "activateAbility",
            seat: "p1",
            sourceId: exhausted.shadowId,
            abilityId: "stunAttackerHere",
          }),
        ).code,
      ).toBe("card_exhausted");

      const noPower = combat();
      noPower.game.edit((draft) => {
        draft.runePools.p1.power.fury = 0;
      });
      expect(
        rejectionOf(() =>
          noPower.game.apply({
            type: "activateAbility",
            seat: "p1",
            sourceId: noPower.shadowId,
            abilityId: "stunAttackerHere",
          }),
        ).code,
      ).toBe("cannot_pay_cost");
    });
  });
});
