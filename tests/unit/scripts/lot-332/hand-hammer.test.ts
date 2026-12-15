import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const hammer = free("Hand Hammer");
const unit = free("Vanguard Sergeant");
const defs = defsOf(hammer, unit);

function activate(game: ReturnType<typeof makeGame>, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear as never,
    abilityId: "kw:equip:0",
  });
}

describe("Hand Hammer: [Equip] :rb_rune_calm:.", () => {
  it("is registered with the Calm Equip cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Hand Hammer")).toBe(true);
    expect(CARD_SCRIPTS["Hand Hammer"]!.keywords).toEqual([
      { id: "equip", value: { power: ["calm"] } },
    ]);
  });

  it("pays one Calm power and attaches to the chosen friendly unit", () => {
    const game = makeGame({ p1: { base: [hammer.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", hammer.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.runePools.p1.power.calm = 1;
    });
    activate(game, gear!);
    if (game.state.pendingDecision !== null) game.decide([target!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1.power.calm ?? 0).toBe(0);
  });

  it("rejects without Calm power or without a friendly unit", () => {
    const noPower = makeGame({ p1: { base: [hammer.id, unit.id] } }, defs);
    const [unpaid] = namedIn(noPower, "p1", "base", hammer.id);
    expect(rejectionOf(() => activate(noPower, unpaid!)).code).toBe("cannot_pay_cost");

    const lonely = makeGame({ p1: { base: [hammer.id] }, p2: { base: [unit.id] } }, defs);
    const [gear] = namedIn(lonely, "p1", "base", hammer.id);
    lonely.edit((draft) => {
      draft.runePools.p1.power.calm = 1;
    });
    expect(rejectionOf(() => activate(lonely, gear!)).code).toBe("no_legal_targets");
  });
});
