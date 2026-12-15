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
  resolveAll,
  settle,
} from "../lot-317/helpers";

const axe = free("Spinning Axe");
const unit = free("Vanguard Sergeant");
const filler = free("Gust");
const defs = defsOf(axe, unit, filler);
const providers = DEFAULT_RULES.effectProviders;

describe("Spinning Axe: [Quick-Draw]. [Equip] :rb_rune_rainbow:. [Temporary].", () => {
  it("is registered with Equip [A] and Temporary, and keeps the printed Quick-Draw timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Spinning Axe")).toBe(true);
    expect(CARD_SCRIPTS["Spinning Axe"]!.keywords).toEqual([
      { id: "equip", value: { power: ["A"] } },
      { id: "temporary" },
    ]);
    expect(def("Spinning Axe").keywords).toEqual([{ id: "quickDraw" }]);
  });

  it("Quick-Draw attaches it to a chosen friendly unit as it is played", () => {
    const game = makeGame({ p1: { hand: [axe.id], base: [unit.id] } }, defs);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.play(axe.id);
    if (game.state.pendingDecision !== null) game.decide([target!]);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", axe.id);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
  });

  it("is a Reaction via Quick-Draw: playable on the opponent's turn", () => {
    const game = makeGame({ p1: { hand: [axe.id], base: [unit.id] } }, defs);
    const [target] = namedIn(game, "p1", "base", unit.id);
    opponentsTurn(game);
    game.play(axe.id, { seat: "p1" });
    if (game.state.pendingDecision !== null) game.decide([target!]);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", axe.id);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
  });

  it("pays [A] to Equip onto a friendly unit", () => {
    const game = makeGame({ p1: { base: [axe.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", axe.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.runePools.p1.power.body = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "kw:equip:0",
    });
    if (game.state.pendingDecision !== null) game.decide([target!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.runePools.p1.power.body).toBe(0);
  });

  it("attached, its Temporary is Inactive and it survives its controller's Beginning Phase", () => {
    const game = makeGame(
      {
        p1: { hand: [axe.id], base: [unit.id], mainDeck: Array<string>(4).fill(filler.id) },
        p2: { mainDeck: Array<string>(4).fill(filler.id) },
      },
      defs,
    );
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.play(axe.id);
    if (game.state.pendingDecision !== null) game.decide([target!]);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", axe.id);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(namedIn(game, "p1", "trash", axe.id)).toHaveLength(0);
  });

  it("unattached, Temporary kills it at the start of its controller's Beginning Phase", () => {
    const game = makeGame(
      {
        p1: { hand: [axe.id], mainDeck: Array<string>(4).fill(filler.id) },
        p2: { mainDeck: Array<string>(4).fill(filler.id) },
      },
      defs,
    );
    game.play(axe.id);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", axe.id);
    expect(gear).toBeDefined();
    expect(
      keywordsOf(game.state, game.defs, gear!, providers).some((k) => k.id === "temporary"),
    ).toBe(true);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", axe.id)).toHaveLength(1);
  });
});
