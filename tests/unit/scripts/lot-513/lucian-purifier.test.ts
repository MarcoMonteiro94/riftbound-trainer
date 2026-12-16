import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  keywordsOf,
  moveCard,
  passiveEffects,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { hasRulesScript } from "@/lib/sim/cards";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, type Game } from "./helpers";

const lucian = free("Lucian - Purifier");
const longSword = free("Long Sword");
const unit = free("Vanguard Sergeant");
const defs = defsOf(lucian, longSword, unit);
const providers = DEFAULT_RULES.effectProviders;

function attach(game: Game, equipment: CardInstanceId, target: CardInstanceId) {
  game.edit((draft) => {
    draft.cards[equipment]!.attachedTo = target;
    (draft.cards[target]!.attachments ??= []).push(equipment);
  });
}

const assaultOf = (game: Game, id: CardInstanceId) =>
  keywordsOf(game.state, game.defs, id, providers).find((keyword) => keyword.id === "assault")
    ?.value ?? 0;

function setup() {
  const game = makeGame(
    {
      p1: { legend: lucian.id, base: [unit.id, longSword.id, longSword.id] },
      p2: { base: [unit.id, longSword.id] },
    },
    defs,
  );
  const [target] = namedIn(game, "p1", "base", unit.id);
  const [mineA, mineB] = namedIn(game, "p1", "base", longSword.id);
  const [enemyUnit] = namedIn(game, "p2", "base", unit.id);
  const [theirs] = namedIn(game, "p2", "base", longSword.id);
  return {
    game,
    target: target!,
    mineA: mineA!,
    mineB: mineB!,
    enemyUnit: enemyUnit!,
    theirs: theirs!,
  };
}

describe("Lucian - Purifier: Your Equipment each give [Assault].", () => {
  it("is registered and Trainer-ready", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Lucian - Purifier")).toBe(true);
    expect(hasRulesScript("Lucian - Purifier")).toBe(true);
    expect(CARD_SCRIPTS["Lucian - Purifier"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [
          {
            affects: { type: "gear", controller: "friendly", tags: ["Equipment"] },
            op: { kind: "grantAbility", ability: { kind: "passive" } },
          },
        ],
      },
    ]);
  });

  it("gives Assault 1 per friendly Equipment attached, each as its own instance (807.2)", () => {
    const { game, target, mineA, mineB } = setup();
    attach(game, mineA, target);
    expect(assaultOf(game, target)).toBe(1);
    expect(
      passiveEffects(game.state, game.defs).filter(
        (effect) => effect.target === target && effect.op.kind === "grantKeyword",
      ),
    ).toHaveLength(1);

    attach(game, mineB, target);
    expect(assaultOf(game, target)).toBe(2);
    expect(
      passiveEffects(game.state, game.defs).filter(
        (effect) => effect.op.kind === "grantKeyword" && effect.target === target,
      ),
    ).toHaveLength(2);
    // An Equipment of the other controller attached to the same unit does not count.
    const { game: mixed, target: other, mineA: a, theirs } = setup();
    attach(mixed, a, other);
    attach(mixed, theirs, other);
    expect(mixed.state.cards[theirs]!.controller).toBe("p2");
    expect(assaultOf(mixed, other)).toBe(1);
  });

  it("does not give Assault to a unit with no Equipment or to an enemy unit", () => {
    const { game, target, enemyUnit, mineA } = setup();
    expect(assaultOf(game, target)).toBe(0);
    expect(assaultOf(game, enemyUnit)).toBe(0);
    attach(game, mineA, target);
    expect(assaultOf(game, enemyUnit)).toBe(0);
  });

  it("ends when the legend leaves the board and when the Equipment detaches", () => {
    const { game, target, mineA, mineB } = setup();
    attach(game, mineA, target);
    attach(game, mineB, target);
    expect(assaultOf(game, target)).toBe(2);

    game.edit((draft) => {
      draft.cards[mineB]!.attachedTo = undefined;
      draft.cards[mineB]!.attachments = undefined;
      draft.cards[target]!.attachments = [mineA];
    });
    expect(assaultOf(game, target)).toBe(1);

    const [legend] = namedIn(game, "p1", "legendZone", lucian.id);
    game.edit((draft) => {
      moveCard(draft, legend!, { zone: "trash", seat: "p1" });
    });
    expect(assaultOf(game, target)).toBe(0);
  });
});
