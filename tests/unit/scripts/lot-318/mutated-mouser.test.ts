import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

const card = free("Mutated Mouser");
const attacker = free("Vanguard Sergeant");
const defs = defsOf(card, attacker);
const providers = DEFAULT_RULES.effectProviders;

describe("Mutated Mouser: [Shield 2]. [Tank].", () => {
  it("is registered with Shield 2 and Tank", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Mutated Mouser")).toBe(true);
    expect(CARD_SCRIPTS["Mutated Mouser"]!.keywords).toEqual([
      { id: "shield", value: 2 },
      { id: "tank" },
    ]);
  });

  it("carries Shield 2 and Tank on the board", () => {
    const game = makeGame({ p1: { base: [card.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", card.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toEqual([
      { id: "shield", value: 2 },
      { id: "tank" },
    ]);
  });

  it("has +2 Might while it is a defender and not while outside combat", () => {
    const game = makeGame({ p1: { base: [card.id] }, p2: { base: [attacker.id] } }, defs);
    const [mouser] = namedIn(game, "p1", "base", card.id);
    const [enemy] = namedIn(game, "p2", "base", attacker.id);
    expect(getMight(game.state, game.defs, mouser!, providers)).toBe(1);
    placeAt(game, 0, "p1", [mouser!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.apply({
      type: "standardMove",
      seat: "p2",
      unitIds: [enemy!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(getMight(game.state, game.defs, mouser!, providers)).toBe(3);
  });
});
