import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const beans = def("Fresh Beans");
const filler = free("Gust");
const actionUnit: CardDefinition = {
  id: "action-unit",
  name: "Action Unit",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
  keywords: [{ id: "action" }],
};
const defs = defsOf(beans, filler, actionUnit);

function inShowdown(game: Game, focus: "p1" | "p2") {
  const battlefield = game.state.battlefields[0]!.card;
  game.edit((draft) => {
    draft.showdown = {
      battlefield,
      kind: "nonCombat",
      focus,
      focusPasses: focus === "p1" ? ["p2"] : ["p1"],
      combat: null,
    };
    draft.chain.priority = focus;
  });
}

function makeGameWith(setup: Parameters<typeof makeGame>[0]) {
  const game = makeGame(
    {
      p1: {
        base: [beans.id],
        mainDeck: Array<string>(6).fill(filler.id),
        ...setup.p1,
      },
      p2: {
        mainDeck: Array<string>(6).fill(filler.id),
        ...setup.p2,
      },
    },
    defs,
  );
  return game;
}

function answerPending(game: Game, answer: unknown) {
  const decision = game.state.pendingDecision!;
  game.apply({
    type: "decide",
    seat: decision.seat,
    decisionId: decision.id,
    answer,
  });
}

describe("Fresh Beans: When you play a unit during a showdown, you may exhaust this to draw 1.", () => {
  it("is registered with the optional trigger conditioned on a Showdown", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Fresh Beans")).toBe(true);
    expect(CARD_SCRIPTS["Fresh Beans"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      optional: true,
      trigger: {
        event: "cardPlayed",
        filter: { type: "unit", controller: "friendly" },
        condition: { kind: "showdown" },
      },
      cost: { exhaustSelf: true },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("during a showdown, exhausting it draws 1; declining keeps it ready", () => {
    const paid = makeGameWith({ p1: { hand: [actionUnit.id] } });
    inShowdown(paid, "p1");
    const [beanId] = namedIn(paid, "p1", "base", beans.id);
    paid.play(actionUnit.id);
    expect(paid.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answerPending(paid, true);
    resolveAll(paid);
    expect(paid.state.cards[beanId!]!.exhausted).toBe(true);
    expect(paid.state.players.p1.mainDeck).toHaveLength(5);
    expect(paid.state.players.p1.hand).toHaveLength(1);

    const declined = makeGameWith({ p1: { hand: [actionUnit.id] } });
    inShowdown(declined, "p1");
    const [declinedBean] = namedIn(declined, "p1", "base", beans.id);
    declined.play(actionUnit.id);
    answerPending(declined, false);
    resolveAll(declined);
    expect(declined.state.cards[declinedBean!]!.exhausted).toBe(false);
    expect(declined.state.players.p1.mainDeck).toHaveLength(6);
    expect(declined.state.players.p1.hand).toHaveLength(0);
  });

  it("does not trigger outside a showdown, or for an enemy unit, or when already exhausted", () => {
    const neutral = makeGameWith({ p1: { hand: [actionUnit.id] } });
    const [neutralBean] = namedIn(neutral, "p1", "base", beans.id);
    neutral.play(actionUnit.id);
    expect(neutral.state.pendingDecision).toBeNull();
    resolveAll(neutral);
    expect(neutral.state.cards[neutralBean!]!.exhausted).toBe(false);

    const enemy = makeGameWith({ p2: { hand: [actionUnit.id] } });
    inShowdown(enemy, "p2");
    enemy.play(actionUnit.id, { seat: "p2" });
    expect(enemy.state.pendingDecision).toBeNull();
    resolveAll(enemy);
    expect(enemy.state.players.p1.mainDeck).toHaveLength(6);

    const exhausted = makeGameWith({ p1: { hand: [actionUnit.id] } });
    inShowdown(exhausted, "p1");
    const [spent] = namedIn(exhausted, "p1", "base", beans.id);
    exhausted.edit((draft) => {
      draft.cards[spent!]!.exhausted = true;
    });
    exhausted.play(actionUnit.id);
    expect(exhausted.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    if (exhausted.state.pendingDecision!.options.includes(false)) {
      answerPending(exhausted, false);
    }
    resolveAll(exhausted);
    expect(exhausted.state.players.p1.mainDeck).toHaveLength(6);
  });
});
