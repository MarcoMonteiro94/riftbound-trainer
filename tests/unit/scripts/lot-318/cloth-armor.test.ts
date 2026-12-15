import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  rejectionOf,
  resolveAll,
  settle,
} from "./helpers";

const card = free("Cloth Armor");
const unit = free("Vanguard Sergeant");
const defs = defsOf(card, unit);
const providers = DEFAULT_RULES.effectProviders;

describe("Cloth Armor: [Quick-Draw]. [Equip] [mind].", () => {
  it("is registered with the Quick-Draw timing and Equip cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Cloth Armor")).toBe(true);
    expect(CARD_SCRIPTS["Cloth Armor"]!.keywords).toEqual([
      { id: "equip", value: { power: ["mind"] } },
    ]);
    expect(def("Cloth Armor").keywords).toEqual([{ id: "quickDraw" }]);
  });

  it("Quick-Draw attaches it to a chosen friendly unit when played", () => {
    const game = makeGame({ p1: { hand: [card.id], base: [unit.id] } }, defs);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.play(card.id);
    settle(game);
    if (game.state.pendingDecision) game.decide([target]);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", card.id);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
  });

  it("is playable on the opponent's turn with Quick-Draw", () => {
    const game = makeGame({ p1: { hand: [card.id], base: [unit.id] } }, defs);
    const [target] = namedIn(game, "p1", "base", unit.id);
    opponentsTurn(game);
    game.play(card.id, { seat: "p1" });
    settle(game);
    if (game.state.pendingDecision) game.decide([target]);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", card.id);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
  });

  it("pays [mind] to attach it with Equip and rejects without a friendly unit", () => {
    const game = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    expect(keywordsOf(game.state, game.defs, gear!, providers)).toContainEqual({
      id: "equip",
      value: { power: ["mind"] },
    });
    game.edit((draft) => {
      draft.runePools.p1.power.mind = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "kw:equip:0",
    });
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.runePools.p1.power.mind).toBe(0);

    const lonely = makeGame({ p1: { base: [card.id] }, p2: { base: [unit.id] } }, defs);
    const [alone] = namedIn(lonely, "p1", "base", card.id);
    lonely.edit((draft) => {
      draft.runePools.p1.power.mind = 1;
    });
    expect(
      rejectionOf(() =>
        lonely.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: alone!,
          abilityId: "kw:equip:0",
        }),
      ).code,
    ).toBe("no_legal_targets");
  });
});
