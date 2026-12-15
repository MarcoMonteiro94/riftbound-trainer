import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const card = free("Rabadon's Deathcrown");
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

describe("Rabadon's Deathcrown: [Unique]. [Equip] :rb_rune_rainbow:.", () => {
  it("is registered with Unique and the rainbow Equip cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rabadon's Deathcrown")).toBe(true);
    expect(CARD_SCRIPTS["Rabadon's Deathcrown"]!.keywords).toEqual([
      { id: "unique" },
      { id: "equip", value: { power: ["A"] } },
    ]);
  });

  it("pays one rainbow Power and attaches to the chosen friendly unit", () => {
    const game = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.runePools.p1.power.mind = 1;
    });
    activate(game, gear!);
    if (game.state.pendingDecision !== null) game.decide([target!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1.power.mind).toBe(0);
  });

  it("rejects without Power and has no legal target with no friendly unit", () => {
    const noPower = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [unpaid] = namedIn(noPower, "p1", "base", card.id);
    expect(rejectionOf(() => activate(noPower, unpaid!)).code).toBe("cannot_pay_cost");

    const lonely = makeGame({ p1: { base: [card.id] }, p2: { base: [unit.id] } }, defs);
    const [gear] = namedIn(lonely, "p1", "base", card.id);
    lonely.edit((draft) => {
      draft.runePools.p1.power.mind = 1;
    });
    expect(rejectionOf(() => activate(lonely, gear!)).code).toBe("no_legal_targets");
  });
});
