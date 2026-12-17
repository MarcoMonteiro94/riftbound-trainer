import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  getMight,
  hasKeyword,
  legalIntents,
  moveCard,
  type CardDefinitionMap,
} from "@/lib/sim/engine";
import {
  calmRune,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  rejectionOf,
  resolveAll,
  rune,
  type Game,
} from "../scripts/lot-323/helpers";

const providers = DEFAULT_RULES.effectProviders;

function equipIntent(game: Game, sourceId: string) {
  return legalIntents(game.state, "p1", game.defs).find(
    (intent) =>
      intent.type === "activateAbility" &&
      intent.sourceId === sourceId &&
      intent.abilityId === "kw:equip:0",
  );
}

function equip(game: Game, gearId: string, targetId: string) {
  const intent = equipIntent(game, gearId);
  expect(intent).toBeDefined();
  game.apply(intent!);
  if (game.state.pendingDecision !== null) {
    expect(optionsOf(game)).toContain(targetId);
    game.decide([targetId]);
  }
  resolveAll(game);
}

describe("Guardian Angel: Equip through the legal intents (#611)", () => {
  const angel = free("Guardian Angel");
  const unitA = free("Vanguard Sergeant");
  const unitB = free("Daring Poro");
  const enemy = free("Daring Poro");
  const defs = defsOf(angel, unitA, unitB, enemy, calmRune, rune);

  it("generates the Equip intent paying one Calm power with a ready Calm rune", () => {
    const game = makeGame(
      {
        p1: { base: [angel.id, unitA.id, unitB.id], runes: [calmRune.id] },
        p2: { base: [enemy.id] },
      },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", angel.id);
    const runeId = game.state.players.p1.base.find(
      (id) => game.state.cards[id]?.defId === calmRune.id,
    );
    const intent = equipIntent(game, gear!);
    expect(intent).toMatchObject({
      type: "activateAbility",
      sourceId: gear,
      abilityId: "kw:equip:0",
      payWith: [{ runeId, ability: "recycle" }],
    });
  });

  it("offers only friendly units as targets and attaches the Equipment to the chosen one", () => {
    const game = makeGame(
      {
        p1: { base: [angel.id, unitA.id, unitB.id], runes: [calmRune.id] },
        p2: { base: [enemy.id] },
      },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", angel.id);
    const [first] = namedIn(game, "p1", "base", unitA.id);
    const [second] = namedIn(game, "p1", "base", unitB.id);
    const [foe] = namedIn(game, "p2", "base", enemy.id);

    game.apply(equipIntent(game, gear!)!);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(optionsOf(game)).toEqual([first, second]);
    expect(optionsOf(game)).not.toContain(foe);
    expect(optionsOf(game)).not.toContain(gear);

    game.decide([second!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(second);
    expect(game.state.cards[second!]!.attachments).toEqual([gear]);
    expect(game.state.cards[first!]!.attachments).toBeUndefined();
  });

  it("has no Equip intent without Calm power or without a friendly unit", () => {
    const noPower = makeGame({ p1: { base: [angel.id, unitA.id], runes: [rune.id] } }, defs);
    const [gear] = namedIn(noPower, "p1", "base", angel.id);
    expect(equipIntent(noPower, gear!)).toBeUndefined();
    expect(
      rejectionOf(() =>
        noPower.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "kw:equip:0",
        }),
      ).code,
    ).toBe("cannot_pay_cost");

    const noTarget = makeGame({ p1: { base: [angel.id], runes: [calmRune.id] } }, defs);
    const [lonely] = namedIn(noTarget, "p1", "base", angel.id);
    expect(equipIntent(noTarget, lonely!)).toBeUndefined();
    expect(
      rejectionOf(() =>
        noTarget.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: lonely!,
          abilityId: "kw:equip:0",
        }),
      ).code,
    ).toBe("no_legal_targets");
  });

  it("detaches the Equipment when the equipped unit leaves the board", () => {
    const game = makeGame({ p1: { base: [angel.id, unitA.id], runes: [calmRune.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", angel.id);
    const [target] = namedIn(game, "p1", "base", unitA.id);
    equip(game, gear!, target!);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);

    game.edit((draft) => {
      moveCard(draft, target!, { zone: "trash", seat: "p1" });
    });
    expect(game.state.cards[target!]).toBeUndefined();
    expect(game.state.cards[gear!]!.attachedTo).toBeUndefined();
    expect(game.state.players.p1.base).toContain(gear);
  });

  it("is deterministic on replay of the same intents", () => {
    const run = () => {
      const game = makeGame(
        { p1: { base: [angel.id, unitA.id, unitB.id], runes: [calmRune.id] } },
        defs,
      );
      const [gear] = namedIn(game, "p1", "base", angel.id);
      const [target] = namedIn(game, "p1", "base", unitB.id);
      equip(game, gear!, target!);
      return { attachedTo: game.state.cards[gear!]!.attachedTo, seq: game.state.seq };
    };
    expect(run()).toEqual(run());
  });
});

describe("Protector's Shield: Equip pays its cost and applies its bonus (#611)", () => {
  const shield = free("Protector's Shield");
  const unit = free("Vanguard Sergeant");
  const orderRune = def("Order Rune");
  const defs: CardDefinitionMap = defsOf(shield, unit, orderRune);

  it("generates the Equip intent paying 1 Energy and attaches +1 Might and Tank", () => {
    const game = makeGame({ p1: { base: [shield.id, unit.id], runes: [orderRune.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", shield.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    const runeId = game.state.players.p1.base.find(
      (id) => game.state.cards[id]?.defId === orderRune.id,
    );
    const intent = equipIntent(game, gear!);
    expect(intent).toMatchObject({
      type: "activateAbility",
      sourceId: gear,
      abilityId: "kw:equip:0",
      payWith: [{ runeId, ability: "exhaust" }],
    });
    expect(getMight(game.state, game.defs, target!, providers)).toBe(4);

    equip(game, gear!, target!);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
    expect(getMight(game.state, game.defs, target!, providers)).toBe(5);
    expect(hasKeyword(game.state, game.defs, target!, "tank", providers)).toBe(true);
  });
});
