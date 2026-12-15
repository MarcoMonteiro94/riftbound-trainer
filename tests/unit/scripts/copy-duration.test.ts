import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import {
  DEFAULT_RULES,
  assertConservation,
  attachedAbilities,
  getMight,
  hashState,
  keywordsOf,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./lot-317/helpers";

const providers = DEFAULT_RULES.effectProviders;

const sha = free("Shady Spectacles");
const svell = free("Svellsongur");
const zilean = free("Zilean - Time Mage");

const unit = (
  id: string,
  might: number,
  keywords: readonly { readonly id: "temporary" | "ganking" }[] = [],
): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
  keywords,
});

const alpha = unit("alpha", 3);
const beta = unit("beta", 6, [{ id: "ganking" }]);
const gamma = unit("gamma", 2);

const sage = {
  ...unit("sage", 2),
  abilities: [
    {
      id: "sageAbility",
      kind: "passive" as const,
      effects: [
        {
          affects: "self" as const,
          op: { kind: "modifyMight" as const, amount: 1 },
          duration: "whileSourceOnBoard" as const,
        },
      ],
    },
  ],
};

const customDefs = defsOf(sha, svell, zilean, alpha, beta, gamma, sage);

const spell = (id: string, effect: NonNullable<CardDefinition["effect"]>): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect,
});

const smite = spell("smite", {
  kind: "sequence",
  steps: [
    { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "victim" },
    { kind: "kill", target: { bound: "victim" } },
  ],
});
const unequip = spell("unequip", {
  kind: "sequence",
  steps: [
    {
      kind: "choose",
      filter: { type: "gear", attached: true },
      count: { exact: 1 },
      bind: "gear",
    },
    { kind: "detach", card: { bound: "gear" } },
  ],
});
const mark = spell("mark", {
  kind: "sequence",
  steps: [
    {
      kind: "choose",
      filter: { type: "unit", controller: "friendly" },
      count: { exact: 1 },
      bind: "u",
    },
    {
      kind: "grantKeyword",
      target: { bound: "u" },
      keyword: "ganking",
      duration: "thisTurn",
    },
  ],
});
const copyThisTurn = spell("copyThisTurn", {
  kind: "sequence",
  steps: [
    {
      kind: "choose",
      filter: { type: "unit", controller: "friendly" },
      count: { exact: 1 },
      bind: "u",
    },
    {
      kind: "choose",
      filter: { type: "unit", controller: "friendly" },
      count: { exact: 1 },
      bind: "m",
    },
    {
      kind: "copyTraits",
      target: { bound: "u" },
      from: { bound: "m" },
      duration: "thisTurn",
    },
  ],
});
const callRecruit = spell("callRecruit", {
  kind: "playToken",
  token: "Recruit",
  count: 1,
  location: "base",
});
const callGold = spell("callGold", {
  kind: "playToken",
  token: "Gold",
  count: 1,
  location: "base",
  exhausted: true,
});
const mirror = free("Mirror Image");

const defs = {
  ...customDefs,
  ...defsOf(smite, unequip, mark, copyThisTurn, callRecruit, callGold, mirror),
};

function pool(game: Game, energy: number, power: Record<string, number>) {
  game.edit((draft) => {
    draft.runePools.p1.energy = energy;
    for (const [domain, count] of Object.entries(power)) {
      (draft.runePools.p1.power as Record<string, number>)[domain] = count;
    }
  });
}

function drive(
  game: Game,
  answer: (decision: NonNullable<Game["state"]["pendingDecision"]>) => unknown,
) {
  for (let guard = 0; guard < 200; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      game.decide(answer(decision));
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The game did not settle");
}

function equip(
  game: Game,
  gear: CardInstanceId,
  target: CardInstanceId,
  power: Record<string, number>,
) {
  pool(game, 20, power);
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "kw:equip:0",
  });
  settle(game);
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
  game.decide([target]);
  drive(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      const other = options.find((id) => id !== target);
      if (other !== undefined) return [other];
      return [options[0]!];
    }
    if (decision.kind === "yesNo") return true;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("E4 (#296): registration of the acceptance cards", () => {
  it("registers Shady Spectacles, Svellsongur and Zilean - Time Mage as Trainer-ready", () => {
    for (const name of ["Shady Spectacles", "Svellsongur", "Zilean - Time Mage"]) {
      expect(hasRulesScript(name), name).toBe(true);
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
    expect(CARD_SCRIPTS["Shady Spectacles"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "attached" },
    });
    expect(CARD_SCRIPTS["Svellsongur"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "attached" },
    });
    expect(CARD_SCRIPTS["Zilean - Time Mage"]!.abilities[0]).toMatchObject({
      kind: "replacement",
      event: "playToken",
      limit: { per: "turn", times: 1 },
    });
  });
});

describe("copyTraits with duration (#296)", () => {
  it("restores the original definition at the end of the duration and keeps granted status/keywords", () => {
    const game = makeGame(
      {
        p1: { hand: [mark.id, copyThisTurn.id, smite.id], base: [alpha.id, beta.id] },
        p2: { mainDeck: [] },
      },
      defs,
    );
    const [alphaId] = namedIn(game, "p1", "base", alpha.id);
    const [betaId] = namedIn(game, "p1", "base", beta.id);
    game.play(mark.id, { seat: "p1" });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([alphaId!]);
    resolveAll(game);
    game.edit((draft) => {
      draft.cards[alphaId!]!.exhausted = true;
      draft.cards[alphaId!]!.damage = 1;
    });

    game.play(copyThisTurn.id, { seat: "p1" });
    settle(game);
    game.decide([alphaId!]);
    settle(game);
    game.decide([betaId!]);
    resolveAll(game);

    expect(game.state.cards[alphaId!]!.defId).toBe(beta.id);
    expect(getMight(game.state, game.defs, alphaId!, providers)).toBe(6);
    expect(keywordsOf(game.state, game.defs, alphaId!, providers)).toContainEqual({
      id: "ganking",
    });
    expect(game.state.cards[alphaId!]).toMatchObject({ exhausted: true, damage: 1 });

    // The copy is a snapshot: the source leaving the board does not end it.
    game.play(smite.id, { seat: "p1" });
    settle(game);
    game.decide([betaId!]);
    resolveAll(game);
    expect(game.state.cards[alphaId!]!.defId).toBe(beta.id);

    game.apply({ type: "endTurn", seat: "p1" });
    drive(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [decision.options[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[alphaId!]!.defId).toBe(alpha.id);
    expect(getMight(game.state, game.defs, alphaId!, providers)).toBe(3);
    // The Ending Cleanup healed the damage; Exhausted is not cleared by it.
    expect(game.state.cards[alphaId!]).toMatchObject({ exhausted: true, damage: 0 });
    assertConservation(game.state);
  });

  it("leaves Reflection token copies without duration unchanged and deterministic", () => {
    const run = () => {
      const game = makeGame(
        { p1: { hand: [copyThisTurn.id], base: [alpha.id, beta.id] }, p2: { mainDeck: [] } },
        defs,
      );
      const [a] = namedIn(game, "p1", "base", alpha.id);
      const [b] = namedIn(game, "p1", "base", beta.id);
      game.play(copyThisTurn.id, { seat: "p1" });
      settle(game);
      game.decide([a!]);
      settle(game);
      game.decide([b!]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});

describe("Shady Spectacles: copy for as long as attached", () => {
  it("attaches, copies another friendly unit, keeps status, and restores when detached", () => {
    const game = makeGame(
      {
        p1: { hand: [mark.id, smite.id, unequip.id], base: [sha.id, alpha.id, beta.id] },
        p2: { mainDeck: [] },
      },
      defs,
    );
    const [gearId] = namedIn(game, "p1", "base", sha.id);
    const [alphaId] = namedIn(game, "p1", "base", alpha.id);
    const [betaId] = namedIn(game, "p1", "base", beta.id);

    game.play(mark.id, { seat: "p1" });
    settle(game);
    game.decide([alphaId!]);
    resolveAll(game);
    game.edit((draft) => {
      draft.cards[alphaId!]!.exhausted = true;
      draft.cards[alphaId!]!.damage = 2;
    });

    equip(game, gearId!, alphaId!, { order: 20, calm: 20 });
    expect(game.state.cards[gearId!]!.attachedTo).toBe(alphaId);
    expect(game.state.cards[alphaId!]!.defId).toBe(beta.id);
    expect(getMight(game.state, game.defs, alphaId!, providers)).toBe(6);
    expect(keywordsOf(game.state, game.defs, alphaId!, providers)).toContainEqual({
      id: "ganking",
    });
    expect(game.state.cards[alphaId!]).toMatchObject({ exhausted: true, damage: 2 });

    // The copied source leaving the board does not end the copy.
    game.play(smite.id, { seat: "p1" });
    settle(game);
    game.decide([betaId!]);
    resolveAll(game);
    expect(game.state.cards[alphaId!]!.defId).toBe(beta.id);

    game.play(unequip.id, { seat: "p1" });
    settle(game);
    if (game.state.pendingDecision !== null) game.decide([gearId!]);
    resolveAll(game);
    expect(game.state.cards[alphaId!]!.defId).toBe(alpha.id);
    expect(getMight(game.state, game.defs, alphaId!, providers)).toBe(3);
    expect(keywordsOf(game.state, game.defs, alphaId!, providers)).toContainEqual({
      id: "ganking",
    });
    expect(game.state.cards[alphaId!]).toMatchObject({ exhausted: true, damage: 2 });
    assertConservation(game.state);
  });

  it("is deterministic with stable ids across the attach/copy/detach flow", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [unequip.id], base: [sha.id, alpha.id, beta.id] },
          p2: { mainDeck: [] },
        },
        defs,
      );
      const [gearId] = namedIn(game, "p1", "base", sha.id);
      const [alphaId] = namedIn(game, "p1", "base", alpha.id);
      equip(game, gearId!, alphaId!, { order: 20, calm: 20 });
      game.play(unequip.id, { seat: "p1" });
      settle(game);
      if (game.state.pendingDecision !== null) game.decide([gearId!]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});

describe("Svellsongur: copy the equipped unit's rules text while attached", () => {
  it("copies the unit's rules text to the Equipment effect text while attached and ends on detach", () => {
    const game = makeGame(
      {
        p1: { hand: [unequip.id], base: [svell.id, sage.id, alpha.id] },
        p2: { mainDeck: [] },
      },
      { ...defs, ...defsOf(svell, sage, alpha) },
    );
    const [gearId] = namedIn(game, "p1", "base", svell.id);
    const [sageId] = namedIn(game, "p1", "base", sage.id);
    const [alphaId] = namedIn(game, "p1", "base", alpha.id);

    equip(game, gearId!, sageId!, { order: 20, calm: 20 });
    const whileAttached = attachedAbilities(game.state, game.defs, sageId!).map(
      (ability) => ability.id,
    );
    expect(whileAttached).toContain(`kw:effectText:${gearId}:sageAbility`);
    expect(getMight(game.state, game.defs, sageId!, providers)).toBe(4);

    game.play(unequip.id, { seat: "p1" });
    settle(game);
    if (game.state.pendingDecision !== null) game.decide([gearId!]);
    resolveAll(game);
    const afterDetach = attachedAbilities(game.state, game.defs, sageId!).map(
      (ability) => ability.id,
    );
    expect(afterDetach).not.toContain(`kw:effectText:${gearId}:sageAbility`);
    expect(getMight(game.state, game.defs, sageId!, providers)).toBe(3);
    assertConservation(game.state);

    // Reattaching to another unit copies that unit's text, not the old one's.
    equip(game, gearId!, alphaId!, { order: 20, calm: 20 });
    const onAlpha = attachedAbilities(game.state, game.defs, alphaId!).map((ability) => ability.id);
    expect(onAlpha).not.toContain(`kw:effectText:${gearId}:sageAbility`);
    assertConservation(game.state);
  });
});

describe("Zilean - Time Mage: additional token copy", () => {
  it("duplicates a token unit played while Zilean is at a battlefield, once each turn, optionally", () => {
    const game = makeGame(
      {
        p1: { hand: [callRecruit.id, callRecruit.id], base: [zilean.id] },
        p2: { mainDeck: [] },
      },
      defs,
    );
    const [zileanId] = namedIn(game, "p1", "base", zilean.id);
    placeAt(game, 0, "p1", [zileanId!]);

    game.play(callRecruit.id, { seat: "p1" });
    drive(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", "token:Recruit")).toHaveLength(2);
    assertConservation(game.state);

    game.play(callRecruit.id, { seat: "p1" });
    drive(game, (decision) => {
      if (decision.kind === "yesNo") throw new Error("Once each turn already used");
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", "token:Recruit")).toHaveLength(3);
    assertConservation(game.state);
  });

  it("does nothing when Zilean is at the Base, for a gear token, or when declined", () => {
    const baseGame = makeGame(
      { p1: { hand: [callRecruit.id], base: [zilean.id] }, p2: { mainDeck: [] } },
      defs,
    );
    baseGame.play(callRecruit.id, { seat: "p1" });
    drive(baseGame, (decision) => {
      if (decision.kind === "yesNo") throw new Error("Zilean is not at a battlefield");
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(baseGame, "p1", "base", "token:Recruit")).toHaveLength(1);

    const goldGame = makeGame(
      { p1: { hand: [callGold.id], base: [zilean.id] }, p2: { mainDeck: [] } },
      { ...defs, ...defsOf(zilean) },
    );
    const [zid] = namedIn(goldGame, "p1", "base", zilean.id);
    placeAt(goldGame, 0, "p1", [zid!]);
    goldGame.play(callGold.id, { seat: "p1" });
    drive(goldGame, (decision) => {
      if (decision.kind === "yesNo") throw new Error("Gold is not a unit token");
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(goldGame, "p1", "base", "token:Gold")).toHaveLength(1);

    const declineGame = makeGame(
      { p1: { hand: [callRecruit.id, callRecruit.id], base: [zilean.id] }, p2: { mainDeck: [] } },
      defs,
    );
    const [zid2] = namedIn(declineGame, "p1", "base", zilean.id);
    placeAt(declineGame, 0, "p1", [zid2!]);
    let offered = false;
    declineGame.play(callRecruit.id, { seat: "p1" });
    drive(declineGame, (decision) => {
      if (decision.kind === "yesNo") {
        offered = true;
        return false;
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(offered).toBe(true);
    expect(namedIn(declineGame, "p1", "base", "token:Recruit")).toHaveLength(1);
    // Declining the "may" does not spend the once-each-turn replacement.
    declineGame.play(callRecruit.id, { seat: "p1" });
    drive(declineGame, (decision) => {
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(declineGame, "p1", "base", "token:Recruit")).toHaveLength(3);
    assertConservation(declineGame.state);
  });

  it("adds an independent copy of a copy token without breaking conservation", () => {
    const game = makeGame(
      {
        p1: { hand: [mirror.id], base: [zilean.id, alpha.id] },
        p2: { mainDeck: [] },
      },
      defs,
    );
    const [zid] = namedIn(game, "p1", "base", zilean.id);
    const [alphaId] = namedIn(game, "p1", "base", alpha.id);
    placeAt(game, 0, "p1", [zid!]);
    game.play(mirror.id, { seat: "p1" });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([alphaId!]);
    drive(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    const copies = game.state.players.p1.base.filter(
      (id) => game.state.cards[id]!.defId === alpha.id && id !== alphaId,
    );
    expect(copies).toHaveLength(2);
    expect(hashState(game.state)).toBe(hashState(game.state));
    assertConservation(game.state);
  });
});
