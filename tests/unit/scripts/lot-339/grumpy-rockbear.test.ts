import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword, keywordValue, legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, makeGame, namedIn, resolveAll, rune, setPool } from "./helpers";

const rockbear = def("Grumpy Rockbear");
const defs = defsOf(rockbear, rune);
const providers = DEFAULT_RULES.effectProviders;

describe("Grumpy Rockbear: [Empower] [12] costing [1] less per rune; Empowered gives [Deflect] and [Shield 3].", () => {
  it("is registered with Empower, the rune discount and the Empowered keywords", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Grumpy Rockbear")).toBe(true);
    expect(CARD_SCRIPTS["Grumpy Rockbear"]!.keywords).toMatchObject([
      { id: "empower", value: { energy: 12 } },
      { id: "empowered" },
    ]);
  });

  it("discounts [1] per rune and grants Deflect and Shield 3 when Empowered", () => {
    const game = makeGame(
      { p1: { base: [rockbear.id], runes: Array<string>(8).fill(rune.id) } },
      defs,
    );
    const [sourceId] = namedIn(game, "p1", "base", rockbear.id);
    setPool(game, 4);
    const intent = legalIntents(game.state, "p1", game.defs).find(
      (candidate) =>
        candidate.type === "activateAbility" &&
        candidate.sourceId === sourceId &&
        candidate.abilityId === "kw:empower:0",
    );
    expect(intent).toBeDefined();
    game.apply(intent!);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[sourceId!]!.empowered).toBe(true);
    expect(hasKeyword(game.state, game.defs, sourceId!, "deflect", providers)).toBe(true);
    expect(hasKeyword(game.state, game.defs, sourceId!, "shield", providers)).toBe(true);
    expect(keywordValue(game.state, game.defs, sourceId!, "shield", providers)).toBe(3);
  });

  it("is not discounted to less than its [12] with only 2 runes", () => {
    const game = makeGame(
      { p1: { base: [rockbear.id], runes: Array<string>(2).fill(rune.id) } },
      defs,
    );
    const [sourceId] = namedIn(game, "p1", "base", rockbear.id);
    setPool(game, 4);
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (candidate) =>
          candidate.type === "activateAbility" &&
          candidate.sourceId === sourceId &&
          candidate.abilityId === "kw:empower:0",
      ),
    ).toBe(false);
  });
});
