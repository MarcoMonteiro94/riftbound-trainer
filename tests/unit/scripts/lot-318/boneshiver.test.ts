import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const card = def("Boneshiver");
const unit = free("Vanguard Sergeant");
const defs = defsOf(card, unit);

function activate(game: ReturnType<typeof makeGame>, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "kw:equip:0",
  });
}

describe("Boneshiver: [Equip] [1][body].", () => {
  it("is registered with the Equip cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Boneshiver")).toBe(true);
    expect(CARD_SCRIPTS["Boneshiver"]!.keywords).toEqual([
      { id: "equip", value: { energy: 1, power: ["body"] } },
    ]);
  });

  it("pays [1][body] and attaches to the chosen friendly unit", () => {
    const game = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.body = 1;
    });
    activate(game, gear!);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1).toMatchObject({ energy: 0, power: { body: 0 } });
  });

  it("has no legal target when it controls no unit", () => {
    const game = makeGame({ p1: { base: [card.id] }, p2: { base: [unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.body = 1;
    });
    expect(rejectionOf(() => activate(game, gear!)).code).toBe("no_legal_targets");
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
      const [gear] = namedIn(game, "p1", "base", card.id);
      game.edit((draft) => {
        draft.runePools.p1.energy = 1;
        draft.runePools.p1.power.body = 1;
      });
      activate(game, gear!);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
