import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import {
  applyIntent,
  cardInstanceId,
  createGame,
  hashState,
  legalIntents,
  projectState,
  replay,
  SEATS,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { stepSchema } from "@/lib/sim/scripts/schema";
import {
  answer,
  def,
  decideOffers,
  defsOf,
  makeGame,
  namedIn,
  rejectionOf,
  type Game,
} from "../lot-387/helpers";

const lux = def("Lux - Crownguard");
const kaisa = def("Kai'Sa - Daughter of the Void");
const ornn = def("Ornn - Fire Below the Mountain");
const renekton = def("Renekton - Butcher of the Sands");
const diana = def("Diana - Scorn of the Moon");

function testCard(
  id: string,
  name: string,
  type: CardDefinition["type"],
  energyCost: number,
  powerCost: CardDefinition["powerCost"],
  extra: Partial<CardDefinition> = {},
): CardDefinition {
  return {
    id,
    name,
    type,
    domains: ["order"],
    energyCost,
    powerCost,
    tags: [],
    ...extra,
  };
}

const spell2 = testCard("test-spell-2", "Test Spell Two", "spell", 2, []);
const spell3 = testCard("test-spell-3", "Test Spell Three", "spell", 3, []);
const spellPower = testCard("test-spell-power", "Test Spell Power", "spell", 0, ["A"]);
const reactionSpell1 = testCard("test-reaction-1", "Test Reaction One", "spell", 1, [], {
  keywords: [{ id: "reaction" }],
});
const unit1 = testCard("test-unit-1", "Test Unit One", "unit", 1, [], { might: 2 });
const unit2 = testCard("test-unit-2", "Test Unit Two", "unit", 2, [], { might: 2 });
const unitPower = testCard("test-unit-power", "Test Unit Power", "unit", 0, ["A"], { might: 2 });
const gearPower = testCard("test-gear-power", "Test Gear Power", "gear", 0, ["A"]);

function activate(
  game: Game,
  sourceId: CardInstanceId,
  abilityId: string,
  seat: Seat = "p1",
): void {
  game.apply({ type: "activateAbility", seat, sourceId, abilityId });
}

function restrictedEnergy(game: Game, seat: Seat = "p1"): number {
  return (game.state.runePools[seat].restricted ?? [])
    .filter((entry) => entry.only === "spells")
    .reduce((sum, entry) => sum + entry.energy, 0);
}

describe("issue #307: restricted resources (Add with spendOnly)", () => {
  it("accepts spendOnly in the Add schema and rejects an unknown restriction", () => {
    expect(stepSchema.safeParse({ kind: "add", energy: 2, spendOnly: "spells" }).success).toBe(
      true,
    );
    expect(
      stepSchema.safeParse({ kind: "add", power: ["A"], spendOnly: "gearOrGearAbilities" }).success,
    ).toBe(true);
    expect(
      stepSchema.safeParse({ kind: "add", energy: 1, spendOnly: "unitsOrUnitAbilities" }).success,
    ).toBe(true);
    expect(stepSchema.safeParse({ kind: "add", energy: 1, spendOnly: "showdowns" }).success).toBe(
      true,
    );
    expect(stepSchema.safeParse({ kind: "add", energy: 1, spendOnly: "anything" }).success).toBe(
      false,
    );
  });

  it("registers the five acceptance cards and marks them Trainer-ready", () => {
    const lot = [
      "Lux - Crownguard",
      "Kai'Sa - Daughter of the Void",
      "Ornn - Fire Below the Mountain",
      "Renekton - Butcher of the Sands",
      "Diana - Scorn of the Moon",
    ];
    for (const name of lot) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
    expect(CARD_SCRIPTS["Lux - Crownguard"]!.abilities).toEqual([
      {
        id: "addEnergyForSpells",
        kind: "activated",
        keywords: [{ id: "reaction" }],
        cost: { exhaustSelf: true },
        effect: { kind: "add", energy: 2, spendOnly: "spells" },
      },
    ]);
  });

  describe("Lux - Crownguard: Energy only to play spells", () => {
    function stage(setup: { energy?: number; hand?: string[] } = {}) {
      const game = makeGame(
        {
          p1: {
            base: [lux.id],
            hand: (setup.hand ?? []).map((id) => id),
          },
        },
        defsOf(lux, spell2, spell3, unit1, unit2),
      );
      game.edit((draft) => {
        if (setup.energy !== undefined) draft.runePools.p1.energy = setup.energy;
      });
      const [luxId] = namedIn(game, "p1", "base", lux.id);
      return { game, luxId: luxId! };
    }

    it("adds 2 restricted Energy to the pool and exhausts Lux", () => {
      const { game, luxId } = stage();
      activate(game, luxId, "addEnergyForSpells");
      expect(game.state.cards[luxId]!.exhausted).toBe(true);
      expect(game.state.runePools.p1.energy).toBe(0);
      expect(game.state.runePools.p1.restricted).toEqual([
        { only: "spells", energy: 2, power: {}, universal: 0 },
      ]);
    });

    it("pays a spell with the restricted Energy, and refuses a unit", () => {
      const { game, luxId } = stage({ hand: [unit2.id] });
      activate(game, luxId, "addEnergyForSpells");
      expect(rejectionOf(() => game.play(unit2.id)).code).toBe("cannot_pay_cost");
      expect(game.state.runePools.p1.restricted).toHaveLength(1);
      const spellGame = stage({ hand: [spell2.id] });
      activate(spellGame.game, spellGame.luxId, "addEnergyForSpells");
      spellGame.game.play(spell2.id);
      expect(spellGame.game.state.runePools.p1.restricted).toBeUndefined();
      expect(spellGame.game.state.runePools.p1.energy).toBe(0);
    });

    it("only offers legal playCard candidates with restricted Energy", () => {
      const { game, luxId } = stage({ hand: [spell2.id, unit2.id] });
      activate(game, luxId, "addEnergyForSpells");
      const offered = legalIntents(game.state, "p1", game.defs).filter(
        (intent) => intent.type === "playCard",
      );
      const playable = offered.map((intent) =>
        intent.type === "playCard" ? game.state.cards[cardInstanceId(intent.cardId)]!.defId : "",
      );
      expect(playable).toContain(spell2.id);
      expect(playable).not.toContain(unit2.id);
    });

    it("mixes pools: unrestricted Energy pays first and leaves the restricted part intact", () => {
      const { game, luxId } = stage({ energy: 1, hand: [unit1.id, spell2.id] });
      activate(game, luxId, "addEnergyForSpells");
      game.play(unit1.id);
      expect(game.state.runePools.p1.energy).toBe(0);
      expect(game.state.runePools.p1.restricted).toEqual([
        { only: "spells", energy: 2, power: {}, universal: 0 },
      ]);
      game.play(spell2.id);
      expect(game.state.runePools.p1.restricted).toBeUndefined();
    });

    it("loses the restricted Energy at the end of the turn", () => {
      const game = makeGame(
        {
          p1: { base: [lux.id], mainDeck: Array<string>(4).fill(spell2.id) },
          p2: { legend: lux.id, mainDeck: Array<string>(4).fill(spell2.id) },
        },
        defsOf(lux, spell2),
      );
      const [luxId] = namedIn(game, "p1", "base", lux.id);
      activate(game, luxId!, "addEnergyForSpells");
      expect(game.state.runePools.p1.restricted).toHaveLength(1);
      game.apply({ type: "endTurn", seat: "p1" });
      expect(game.state.runePools.p1.restricted).toBeUndefined();
      expect(restrictedEnergy(game)).toBe(0);
    });

    it("refuses a cost that the restricted Energy cannot complete", () => {
      const { game, luxId } = stage({ hand: [spell3.id] });
      activate(game, luxId, "addEnergyForSpells");
      expect(rejectionOf(() => game.play(spell3.id)).code).toBe("cannot_pay_cost");
      expect(restrictedEnergy(game)).toBe(2);
    });
  });

  describe("Kai'Sa - Daughter of the Void: rainbow Power only to play spells", () => {
    function stage() {
      const game = makeGame(
        {
          p1: { legend: kaisa.id, hand: [spellPower.id], base: [] },
          p2: { legend: lux.id, hand: [gearPower.id], base: [] },
        },
        defsOf(kaisa, lux, spellPower, unitPower, gearPower),
      );
      const [legend] = namedIn(game, "p1", "legendZone", kaisa.id);
      return { game, legend: legend! };
    }

    it("pays a spell with restricted universal Power, but not a unit", () => {
      const spell = stage();
      activate(spell.game, spell.legend, "addRainbowForSpells");
      expect(spell.game.state.runePools.p1.universal).toBe(0);
      expect(spell.game.state.runePools.p1.restricted).toEqual([
        { only: "spells", energy: 0, power: {}, universal: 1 },
      ]);
      spell.game.play(spellPower.id);
      expect(spell.game.state.runePools.p1.restricted).toBeUndefined();

      const unit = makeGame(
        {
          p1: { legend: kaisa.id, hand: [unitPower.id] },
          p2: { legend: lux.id, base: [] },
        },
        defsOf(kaisa, lux, unitPower),
      );
      const [legend] = namedIn(unit, "p1", "legendZone", kaisa.id);
      activate(unit, legend!, "addRainbowForSpells");
      expect(rejectionOf(() => unit.play(unitPower.id)).code).toBe("cannot_pay_cost");
    });
  });

  describe("Ornn - Fire Below the Mountain: rainbow Power for gear and gear abilities", () => {
    const henge: CardDefinition = {
      ...def("Ancient Henge"),
      id: "test-rainbow-gear",
      name: "Test Rainbow Gear",
    };
    const hengeScript = {
      name: "Test Rainbow Gear",
      abilities: [
        {
          id: "drawForRainbow",
          kind: "activated",
          cost: { power: ["A"] },
          effect: { kind: "draw", amount: 1 },
        },
      ],
    };

    function stage(hand: string[], extra: CardDefinition[] = []) {
      const game = makeGame(
        {
          p1: { legend: ornn.id, hand },
          p2: { legend: lux.id },
        },
        defsOf(ornn, lux, gearPower, unitPower, henge, ...extra),
        [hengeScript],
      );
      const [legend] = namedIn(game, "p1", "legendZone", ornn.id);
      return { game, legend: legend! };
    }

    it("pays playing a gear and using a gear ability, but not a unit", () => {
      const playGear = stage([gearPower.id]);
      activate(playGear.game, playGear.legend, "addRainbowForGear");
      playGear.game.play(gearPower.id);
      expect(playGear.game.state.runePools.p1.restricted).toBeUndefined();

      const ability = makeGame(
        {
          p1: { legend: ornn.id, base: [henge.id] },
          p2: { legend: lux.id },
        },
        defsOf(ornn, lux, henge),
        [hengeScript],
      );
      const [legend] = namedIn(ability, "p1", "legendZone", ornn.id);
      const [gear] = namedIn(ability, "p1", "base", henge.id);
      activate(ability, legend!, "addRainbowForGear");
      activate(ability, gear!, "drawForRainbow");
      expect(ability.state.runePools.p1.restricted).toBeUndefined();

      const unit = stage([unitPower.id]);
      activate(unit.game, unit.legend, "addRainbowForGear");
      expect(rejectionOf(() => unit.game.play(unitPower.id)).code).toBe("cannot_pay_cost");
    });
  });

  describe("Renekton - Butcher of the Sands: Energy for units or activated abilities of units", () => {
    const brute = def("Renekton - Brute");

    function stage(hand: string[] = [], base: CardDefinition[] = []) {
      const game = makeGame(
        {
          p1: { legend: renekton.id, hand, base: base.map((card) => card.id) },
          p2: { legend: lux.id },
        },
        defsOf(renekton, lux, spell2, unit2, brute, ...base),
      );
      const [legend] = namedIn(game, "p1", "legendZone", renekton.id);
      return { game, legend: legend! };
    }

    it("pays the [2] Power cost, then a unit or a unit activated ability", () => {
      const playUnit = stage([unit2.id]);
      playUnit.game.edit((draft) => {
        draft.runePools.p1.universal = 2;
      });
      activate(playUnit.game, playUnit.legend, "addEnergyForUnits");
      expect(playUnit.game.state.runePools.p1.universal).toBe(0);
      expect(playUnit.game.state.runePools.p1.restricted).toEqual([
        { only: "unitsOrUnitAbilities", energy: 2, power: {}, universal: 0 },
      ]);
      playUnit.game.play(unit2.id);
      expect(playUnit.game.state.runePools.p1.restricted).toBeUndefined();

      const activateAbilityGame = stage([], [brute]);
      activateAbilityGame.game.edit((draft) => {
        draft.runePools.p1.universal = 2;
      });
      const [unit] = namedIn(activateAbilityGame.game, "p1", "base", brute.id);
      activate(activateAbilityGame.game, activateAbilityGame.legend, "addEnergyForUnits");
      activate(activateAbilityGame.game, unit!, "giveMight");
      expect(activateAbilityGame.game.state.runePools.p1.restricted).toEqual([
        { only: "unitsOrUnitAbilities", energy: 1, power: {}, universal: 0 },
      ]);
      expect(activateAbilityGame.game.state.cards[unit!]!.exhausted).toBe(false);
    });

    it("does not pay a spell", () => {
      const game = stage([spell2.id]);
      game.game.edit((draft) => {
        draft.runePools.p1.universal = 2;
      });
      activate(game.game, game.legend, "addEnergyForUnits");
      expect(rejectionOf(() => game.game.play(spell2.id)).code).toBe("cannot_pay_cost");
    });
  });

  describe("Diana - Scorn of the Moon: Energy only during showdowns", () => {
    function stage(hand: string[]) {
      const game = makeGame(
        {
          p1: { legend: diana.id, hand, base: [unit1.id] },
          p2: { legend: lux.id, base: [unit1.id] },
        },
        defsOf(diana, lux, reactionSpell1, unit1),
      );
      const [legend] = namedIn(game, "p1", "legendZone", diana.id);
      const [unit] = namedIn(game, "p1", "base", unit1.id);
      return { game, legend: legend!, unit: unit! };
    }

    it("refuses a cost outside a showdown and pays one during a showdown", () => {
      const outside = stage([reactionSpell1.id]);
      activate(outside.game, outside.legend, "addEnergyForShowdowns");
      expect(rejectionOf(() => outside.game.play(reactionSpell1.id)).code).toBe("cannot_pay_cost");

      const during = stage([reactionSpell1.id]);
      activate(during.game, during.legend, "addEnergyForShowdowns");
      during.game.apply({
        type: "standardMove",
        seat: "p1",
        unitIds: [during.unit],
        destination: { kind: "battlefield", id: during.game.state.battlefields[0]!.card },
      });
      expect(during.game.state.showdown).not.toBeNull();
      during.game.play(reactionSpell1.id);
      expect(during.game.state.runePools.p1.restricted).toBeUndefined();
    });
  });

  it("the pending yes/no decision rejects a cost restricted resources cannot pay", () => {
    const triggerUnit = testCard("test-trigger-unit", "Trigger Cost Unit", "unit", 0, [], {
      might: 1,
    });
    const triggerScript = {
      name: "Trigger Cost Unit",
      abilities: [
        {
          id: "onPlayPayDraw",
          kind: "triggered",
          optional: true,
          trigger: { event: "cardPlayed", filter: { self: true } },
          cost: { energy: 1 },
          effect: { kind: "draw", amount: 1 },
        },
      ],
    };
    const game = makeGame(
      {
        p1: { base: [lux.id], hand: [triggerUnit.id] },
        p2: { legend: lux.id },
      },
      defsOf(lux, triggerUnit, spell2),
      [triggerScript],
    );
    const [luxId] = namedIn(game, "p1", "base", lux.id);
    activate(game, luxId!, "addEnergyForSpells");
    game.play(triggerUnit.id);
    // Resolve the unit entering; its optional trigger asks a yes/no.
    for (let i = 0; i < 10 && game.state.pendingDecision === null; i += 1) {
      if (game.state.chain.items.length > 0) game.passBoth();
      else break;
    }
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    const offers = decideOffers(game.state, game.defs);
    expect(offers.some((offer) => offer.answer === true)).toBe(false);
    expect(rejectionOf(() => game.decide(true)).code).toBe("invalid_intent");
    answer(game, false);
    expect(game.state.runePools.p1.restricted).toHaveLength(1);
  });

  it("projects the restricted pool publicly and replays rune and restricted Add activations", () => {
    const restrictedLegend: CardDefinition = {
      ...testCard("a-legend", "Restricted Legend", "legend", 0, []),
      domains: ["fury", "calm"],
      abilities: [
        {
          id: "addForSpells",
          kind: "activated",
          keywords: [{ id: "reaction" }],
          cost: { exhaustSelf: true },
          effect: { kind: "add", energy: 1, spendOnly: "spells" },
        },
      ],
    };
    const replaySpell = testCard("replay-spell", "Replay Spell", "spell", 1, []);
    const replayDefs: CardDefinitionMap = {
      ...DECK_DEFS,
      "a-legend": restrictedLegend,
      "replay-spell": replaySpell,
    };
    const deck = {
      legend: "a-legend",
      champion: "a-champion",
      mainDeck: Array<string>(10).fill("replay-spell"),
      runeDeck: Array<string>(12).fill("a-rune-fury"),
      battlefields: ["a-bf-1", "a-bf-2", "a-bf-3"],
    };
    const config = { seed: 31, mode: "duel" as const, players: { p1: deck, p2: deck } };
    let state: GameState = createGame(config, replayDefs);
    const log: IntentInput[] = [];
    let runeActivated = false;
    let restrictedAdd = false;
    let spellPlayed = false;
    for (let step = 0; step < 300 && !(runeActivated && restrictedAdd && spellPlayed); step += 1) {
      const seat = SEATS.find((candidate) =>
        legalIntents(state, candidate, replayDefs).some((intent) => intent.type !== "concede"),
      );
      if (seat === undefined) break;
      const options = legalIntents(state, seat, replayDefs).filter(
        (intent) => intent.type !== "concede",
      );
      const pick =
        options.find((intent) => intent.type === "mulligan" && intent.cardIds.length === 0) ??
        options.find((intent) => intent.type === "startGame") ??
        (!restrictedAdd
          ? options.find((intent) => intent.type === "activateAbility")
          : undefined) ??
        (restrictedAdd && !spellPlayed
          ? options.find((intent) => intent.type === "playCard")
          : undefined) ??
        (!runeActivated ? options.find((intent) => intent.type === "activateRune") : undefined) ??
        options.find((intent) => intent.type === "endTurn") ??
        options.find((intent) => intent.type === "activateRune");
      if (pick === undefined) break;
      if (pick.type === "activateRune") runeActivated = true;
      if (pick.type === "activateAbility") restrictedAdd = true;
      if (pick.type === "playCard") spellPlayed = true;
      log.push(pick);
      state = applyIntent(state, pick, replayDefs).state;
    }
    expect(runeActivated).toBe(true);
    expect(restrictedAdd).toBe(true);
    expect(spellPlayed).toBe(true);
    expect(state.runePools.p1.restricted).toBeUndefined();
    const view = projectState(state, "p2");
    expect(view.runePools.p1).toEqual(state.runePools.p1);
    const once = replay(config, log, replayDefs);
    const twice = replay(config, log, replayDefs);
    expect(hashState(once.state)).toBe(hashState(state));
    expect(hashState(twice.state)).toBe(hashState(once.state));
  });
});
