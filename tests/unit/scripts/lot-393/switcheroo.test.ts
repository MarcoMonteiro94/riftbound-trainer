import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import {
  DEFAULT_RULES,
  getMight,
  hasKeyword,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  resolveAll,
  type Game,
} from "../lot-317/helpers";

const switcheroo = free("Switcheroo");

const unit = (id: string, might: number): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
});
const small = unit("small-unit", 3);
const big = unit("big-unit", 7);
const other = unit("other-unit", 2);
const defs = defsOf(switcheroo, small, big, other);

function rejectionOf(run: () => unknown): string | null {
  try {
    run();
  } catch (error) {
    if (error instanceof Error && "code" in error) return String((error as { code: unknown }).code);
  }
  return null;
}

function battlefieldId(game: Game, index: 0 | 1): CardInstanceId {
  return game.state.battlefields[index]!.card;
}

describe("Switcheroo: [Hidden]. [Action]. Swap the Might of two units at the same battlefield this turn.", () => {
  it("is registered, Trainer-ready, Hidden, and has an effect", () => {
    expect(hasRulesScript("Switcheroo")).toBe(true);
    expect(cardRulesSupport(findCatalogCard("Switcheroo")!)).toBe(true);
    const def = free("Switcheroo");
    expect(CARD_SCRIPTS["Switcheroo"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(CARD_SCRIPTS["Switcheroo"]!.effect).toMatchObject({ kind: "sequence" });
    expect(def.keywords?.some((keyword) => keyword.id === "action")).toBe(true);
  });

  it("swaps the Might of two units at the chosen battlefield this turn, restoring it next turn", () => {
    const game = makeGame(
      {
        p1: { hand: [switcheroo.id], base: [small.id, big.id] },
        p2: { base: [other.id] },
      },
      defs,
    );
    const [smallId] = namedIn(game, "p1", "base", small.id);
    const [bigId] = namedIn(game, "p1", "base", big.id);
    const [otherId] = namedIn(game, "p2", "base", other.id);
    placeAt(game, 0, "p1", [smallId!, bigId!]);
    placeAt(game, 1, "p2", [otherId!]);
    const spellId = game.state.players.p1.hand[0]!;
    expect(
      hasKeyword(game.state, game.defs, spellId, "hidden", DEFAULT_RULES.effectProviders),
    ).toBe(true);
    game.play(switcheroo.id);
    // Only battlefield 0 has two units, and they are the only two there:
    // the targets are the only legal ones and need no decision.
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(getMight(game.state, game.defs, smallId!, DEFAULT_RULES.effectProviders)).toBe(7);
    expect(getMight(game.state, game.defs, bigId!, DEFAULT_RULES.effectProviders)).toBe(3);
    expect(getMight(game.state, game.defs, otherId!, DEFAULT_RULES.effectProviders)).toBe(2);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(getMight(game.state, game.defs, smallId!, DEFAULT_RULES.effectProviders)).toBe(3);
    expect(getMight(game.state, game.defs, bigId!, DEFAULT_RULES.effectProviders)).toBe(7);
  });

  it("rejects a battlefield with fewer than two units (355.8)", () => {
    const game = makeGame(
      {
        p1: { hand: [switcheroo.id], base: [small.id] },
        p2: { base: [other.id] },
      },
      defs,
    );
    const [smallId] = namedIn(game, "p1", "base", small.id);
    const [otherId] = namedIn(game, "p2", "base", other.id);
    placeAt(game, 0, "p1", [smallId!]);
    placeAt(game, 1, "p2", [otherId!]);
    expect(rejectionOf(() => game.play(switcheroo.id))).toBe("no_legal_targets");
  });

  it("only offers units at the chosen battlefield, never one at another", () => {
    const game = makeGame(
      {
        p1: { hand: [switcheroo.id], base: [small.id, big.id, other.id] },
      },
      defs,
    );
    const [smallId] = namedIn(game, "p1", "base", small.id);
    const [bigId] = namedIn(game, "p1", "base", big.id);
    const [otherId] = namedIn(game, "p1", "base", other.id);
    placeAt(game, 0, "p1", [smallId!, bigId!, otherId!]);
    game.play(switcheroo.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    const units = optionsOf(game);
    expect([...units].sort()).toEqual([smallId!, bigId!, otherId!].sort());
    expect(units).not.toContain(battlefieldId(game, 0));
    // Choosing two of the three units at that battlefield swaps them.
    game.decide([smallId!, bigId!]);
    resolveAll(game);
    expect(getMight(game.state, game.defs, smallId!, DEFAULT_RULES.effectProviders)).toBe(7);
    expect(getMight(game.state, game.defs, bigId!, DEFAULT_RULES.effectProviders)).toBe(3);
    expect(getMight(game.state, game.defs, otherId!, DEFAULT_RULES.effectProviders)).toBe(2);
  });

  it("is deterministic", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [switcheroo.id], base: [small.id, big.id] } }, defs);
      const [smallId] = namedIn(game, "p1", "base", small.id);
      const [bigId] = namedIn(game, "p1", "base", big.id);
      placeAt(game, 0, "p1", [smallId!, bigId!]);
      game.play(switcheroo.id);
      resolveAll(game);
      return JSON.stringify(game.state);
    };
    expect(run()).toBe(run());
  });
});
