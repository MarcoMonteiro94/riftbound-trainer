import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const card = free("Shurelya's Requiem");
const unit = free("Vanguard Sergeant");
const defs = defsOf(card, unit);

function activate(game: Game, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "kw:equip:0",
  });
}

describe("Shurelya's Requiem: [Unique]. [Equip] :rb_rune_rainbow:. When you play this, ready your units.", () => {
  it("is registered with Unique, Equip [A] and the play ready trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Shurelya's Requiem")).toBe(true);
    expect(CARD_SCRIPTS["Shurelya's Requiem"]!.keywords).toEqual([
      { id: "unique" },
      { id: "equip", value: { power: ["A"] } },
    ]);
    expect(CARD_SCRIPTS["Shurelya's Requiem"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "ready", target: { type: "unit", controller: "friendly" } },
    });
  });

  it("readies every friendly unit, not the opponent's", () => {
    const game = makeGame(
      {
        p1: { hand: [card.id], base: [unit.id, unit.id] },
        p2: { base: [unit.id] },
      },
      defs,
    );
    const [mineA, mineB] = namedIn(game, "p1", "base", unit.id);
    const [theirs] = namedIn(game, "p2", "base", unit.id);
    game.edit((draft) => {
      for (const id of [mineA!, mineB!, theirs!]) draft.cards[id]!.exhausted = true;
    });
    game.play(card.id);
    resolveAll(game);
    expect(game.state.cards[mineA!]!.exhausted).toBe(false);
    expect(game.state.cards[mineB!]!.exhausted).toBe(false);
    expect(game.state.cards[theirs!]!.exhausted).toBe(true);
  });

  it("plays with no units without asking and equips for one rainbow Power", () => {
    const empty = makeGame({ p1: { hand: [card.id] } }, defs);
    empty.play(card.id);
    resolveAll(empty);
    expect(empty.state.pendingDecision).toBeNull();
    expect(namedIn(empty, "p1", "base", card.id)).toHaveLength(1);

    const equip = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [gear] = namedIn(equip, "p1", "base", card.id);
    const [target] = namedIn(equip, "p1", "base", unit.id);
    equip.edit((draft) => {
      draft.runePools.p1.power.mind = 1;
    });
    activate(equip, gear!);
    if (equip.state.pendingDecision !== null) equip.decide([target!]);
    resolveAll(equip);
    expect(equip.state.cards[gear!]!.attachedTo).toBe(target);
  });
});
