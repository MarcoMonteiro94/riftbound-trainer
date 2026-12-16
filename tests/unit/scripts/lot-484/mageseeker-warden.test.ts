import { describe, expect, it } from "vitest";
import { legalIntents, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  spellDef,
  unitDef,
} from "./helpers";

const mageseeker = free("Mageseeker Warden");
const soldier = free("Vanguard Sergeant");
const enemyGear: CardDefinition = {
  id: "enemyGear",
  name: "enemyGear",
  type: "gear",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const readySpell = spellDef("readySpell", {
  kind: "sequence",
  steps: [
    {
      kind: "choose",
      filter: { type: ["unit", "gear"], controller: "enemy", exhausted: true },
      count: { exact: 1 },
      bind: "target",
    },
    { kind: "ready", target: { bound: "target" } },
  ],
});
const abilitySource = unitDef("abilitySource", 1, {
  abilities: [
    {
      id: "readyEnemy",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: ["unit", "gear"], controller: "enemy", exhausted: true },
            count: { exact: 1 },
            bind: "target",
          },
          { kind: "ready", target: { bound: "target" } },
        ],
      },
    },
  ],
});
const defs = defsOf(mageseeker, soldier, enemyGear, readySpell, abilitySource);

function stageAtBattlefield() {
  const game = makeGame(
    {
      p1: { base: [mageseeker.id] },
      p2: { hand: [soldier.id] },
    },
    defs,
  );
  const [mageseekerId] = namedIn(game, "p1", "base", mageseeker.id);
  placeAt(game, 0, "p1", [mageseekerId!]);
  game.edit((draft) => {
    draft.battlefields[1]!.controller = "p2";
    draft.cards[draft.battlefields[1]!.card]!.controller = "p2";
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
  });
  return { game, mageseekerId: mageseekerId! };
}

function stageReady(options: { atBattlefield: boolean }) {
  const game = makeGame(
    {
      p1: { base: [mageseeker.id, abilitySource.id], hand: [readySpell.id] },
      p2: { base: [enemyGear.id] },
    },
    defs,
  );
  const [mageseekerId] = namedIn(game, "p1", "base", mageseeker.id);
  const [enemy] = namedIn(game, "p2", "base", enemyGear.id);
  if (options.atBattlefield) placeAt(game, 0, "p1", [mageseekerId!]);
  game.edit((draft) => {
    draft.cards[enemy!]!.exhausted = true;
  });
  return { game, enemyId: enemy!, mageseekerId: mageseekerId! };
}

describe("Mageseeker Warden: While I'm at a battlefield, opponents can only play units to their base.", () => {
  it("is registered with both battlefield passives", () => {
    expect(CARD_SCRIPTS["Mageseeker Warden"]!.abilities).toMatchObject([
      {
        kind: "passive",
        condition: { kind: "source", filter: { location: "battlefield" } },
        effects: [
          {
            affects: { player: "opponent" },
            op: { kind: "restriction", action: "playUnitToBattlefield" },
          },
        ],
      },
      {
        kind: "passive",
        condition: { kind: "source", filter: { location: "battlefield" } },
        effects: [
          {
            affects: { type: ["unit", "gear"], controller: "enemy" },
            op: { kind: "restriction", action: "ready", sourceType: "spellOrAbility" },
          },
        ],
      },
    ]);
  });

  it("stops opponents from playing units to a battlefield and only offers their Base", () => {
    const { game } = stageAtBattlefield();
    const [unit] = namedIn(game, "p2", "hand", soldier.id);
    const field = game.state.battlefields[1]!.card;
    expect(
      rejectionOf(() =>
        game.apply({
          type: "playCard",
          seat: "p2",
          cardId: unit!,
          location: { kind: "battlefield", id: field },
        }),
      ).code,
    ).toBe("restricted");
    const offers = legalIntents(game.state, "p2", game.defs).filter(
      (intent) => intent.type === "playCard" && intent.cardId === unit,
    );
    expect(offers.length).toBeGreaterThan(0);
    expect(
      offers.every((intent) => intent.type === "playCard" && intent.location?.kind === "base"),
    ).toBe(true);
    expect(() =>
      game.apply({
        type: "playCard",
        seat: "p2",
        cardId: unit!,
        location: { kind: "base", seat: "p2" },
      }),
    ).not.toThrow();
  });

  it("does not restrict plays while the Warden is not at a battlefield", () => {
    const { game, mageseekerId } = stageAtBattlefield();
    // Move the Warden back to its Base.
    game.edit((draft) => {
      draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter(
        (id) => id !== mageseekerId,
      );
      draft.players.p1.base.push(mageseekerId);
    });
    const [unit] = namedIn(game, "p2", "hand", soldier.id);
    expect(() =>
      game.apply({
        type: "playCard",
        seat: "p2",
        cardId: unit!,
        location: { kind: "battlefield", id: game.state.battlefields[1]!.card },
      }),
    ).not.toThrow();
  });
});

describe("Mageseeker Warden: While I'm at a battlefield, spells and abilities can't ready enemy units and gear.", () => {
  it("stops a spell from readying an enemy gear, but not without the Warden there", () => {
    const withWarden = stageReady({ atBattlefield: true });
    withWarden.game.play(readySpell.id);
    if (withWarden.game.state.pendingDecision) withWarden.game.decide([withWarden.enemyId]);
    resolveAll(withWarden.game);
    expect(withWarden.game.state.cards[withWarden.enemyId]!.exhausted).toBe(true);

    const without = stageReady({ atBattlefield: false });
    without.game.play(readySpell.id);
    if (without.game.state.pendingDecision) without.game.decide([without.enemyId]);
    resolveAll(without.game);
    expect(without.game.state.cards[without.enemyId]!.exhausted).toBe(false);
  });

  it("stops an activated ability from readying an enemy gear, but not without the Warden there", () => {
    const withWarden = stageReady({ atBattlefield: true });
    const [source] = namedIn(withWarden.game, "p1", "base", abilitySource.id);
    withWarden.game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: source!,
      abilityId: "readyEnemy",
    });
    if (withWarden.game.state.pendingDecision) withWarden.game.decide([withWarden.enemyId]);
    resolveAll(withWarden.game);
    expect(withWarden.game.state.cards[withWarden.enemyId]!.exhausted).toBe(true);

    const without = stageReady({ atBattlefield: false });
    const [source2] = namedIn(without.game, "p1", "base", abilitySource.id);
    without.game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: source2!,
      abilityId: "readyEnemy",
    });
    if (without.game.state.pendingDecision) without.game.decide([without.enemyId]);
    resolveAll(without.game);
    expect(without.game.state.cards[without.enemyId]!.exhausted).toBe(false);
  });

  it("still lets the Awaken Phase ready enemy units and gear", () => {
    const game = makeGame(
      {
        p1: { base: [mageseeker.id], mainDeck: Array<string>(5).fill(mageseeker.id) },
        p2: { base: [enemyGear.id], mainDeck: Array<string>(5).fill(enemyGear.id) },
      },
      defs,
    );
    const [mageseekerId] = namedIn(game, "p1", "base", mageseeker.id);
    const [enemy] = namedIn(game, "p2", "base", enemyGear.id);
    placeAt(game, 0, "p1", [mageseekerId!]);
    game.edit((draft) => {
      draft.cards[enemy!]!.exhausted = true;
    });
    game.apply({ type: "endTurn", seat: "p1" });
    expect(game.state.cards[enemy!]!.exhausted).toBe(false);
  });
});
