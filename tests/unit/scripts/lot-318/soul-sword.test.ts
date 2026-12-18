import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const card = def("Soul Sword");
const unit = free("Vanguard Sergeant");
const defs = defsOf(card, unit);
const providers = DEFAULT_RULES.effectProviders;

function activate(game: ReturnType<typeof makeGame>, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "kw:equip:0",
  });
}

describe("Soul Sword: [Equip] [calm].", () => {
  it("is registered with the Equip cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Soul Sword")).toBe(true);
    expect(CARD_SCRIPTS["Soul Sword"]!.keywords).toEqual([
      { id: "equip", value: { power: ["calm"] } },
    ]);
    expect(CARD_SCRIPTS["Soul Sword"]!.effectText).toMatchObject([
      {
        id: "level3Might",
        kind: "passive",
        condition: { kind: "xp", whose: "you", compare: { op: "gte", value: 3 } },
      },
    ]);
  });

  it("pays [calm] and attaches to the chosen friendly unit", () => {
    const game = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.runePools.p1.power.calm = 1;
    });
    activate(game, gear!);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1.power.calm).toBe(0);
  });

  it("gives the equipped unit +1 Might and another +1 at 3+ XP", () => {
    const game = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    expect(getMight(game.state, game.defs, target!, providers)).toBe(4);
    game.edit((draft) => {
      draft.runePools.p1.power.calm = 1;
    });
    activate(game, gear!);
    resolveAll(game);
    expect(getMight(game.state, game.defs, target!, providers)).toBe(5);
    game.edit((draft) => {
      draft.players.p1.xp = 2;
    });
    expect(getMight(game.state, game.defs, target!, providers)).toBe(5);
    game.edit((draft) => {
      draft.players.p1.xp = 3;
    });
    expect(getMight(game.state, game.defs, target!, providers)).toBe(6);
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
