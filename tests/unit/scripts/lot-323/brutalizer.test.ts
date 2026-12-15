import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  calmRune,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const card = free("Brutalizer");
const unit = free("Vanguard Sergeant");
const defs = defsOf(card, unit, calmRune);

function activate(game: Game, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "kw:equip:0",
  });
}

describe("Brutalizer: [Equip] :rb_rune_calm:.", () => {
  it("is registered with the Equip cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Brutalizer")).toBe(true);
    expect(CARD_SCRIPTS["Brutalizer"]!.keywords).toEqual([
      { id: "equip", value: { power: ["calm"] } },
    ]);
  });

  it("pays one Calm power and attaches to the chosen friendly unit", () => {
    const game = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.runePools.p1.power.calm = 1;
    });
    activate(game, gear!);
    if (game.state.pendingDecision !== null) game.decide([target!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1.power.calm).toBe(0);
  });

  it("rejects without Calm power", () => {
    const game = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    expect(rejectionOf(() => activate(game, gear!)).code).toBe("cannot_pay_cost");
  });

  it("has no legal target when it controls no unit", () => {
    const game = makeGame({ p1: { base: [card.id] }, p2: { base: [unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    game.edit((draft) => {
      draft.runePools.p1.power.calm = 1;
    });
    expect(rejectionOf(() => activate(game, gear!)).code).toBe("no_legal_targets");
  });
});
