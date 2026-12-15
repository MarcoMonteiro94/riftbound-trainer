import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf, legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const ascetic = free("Serene Ascetic");
const defs = defsOf(ascetic);
const providers = DEFAULT_RULES.effectProviders;

function activate(game: Game, sourceId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId,
    abilityId: "kw:empower:0",
  });
}

function empower(game: Game, sourceId: string) {
  const intent = legalIntents(game.state, "p1", game.defs).find(
    (candidate) =>
      candidate.type === "activateAbility" &&
      candidate.sourceId === sourceId &&
      candidate.abilityId === "kw:empower:0",
  );
  expect(intent).toBeDefined();
  return game.apply(intent!);
}

describe("Serene Ascetic: [Empower] [3]. [Empowered][>] I have [Deflect] and [Shield 3].", () => {
  it("is registered with Empower [3] and the Empowered keyword grant", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Serene Ascetic")).toBe(true);
    expect(CARD_SCRIPTS["Serene Ascetic"]!.keywords).toMatchObject([
      { id: "empower", value: { energy: 3 } },
      { id: "empowered" },
    ]);
  });

  it("gains Deflect 1 and Shield 3 only while Empowered", () => {
    const game = makeGame({ p1: { base: [ascetic.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", ascetic.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers).map(({ id }) => id)).not.toContain(
      "deflect",
    );
    expect(keywordsOf(game.state, game.defs, unit!, providers).map(({ id }) => id)).not.toContain(
      "shield",
    );
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(3);
    game.edit((draft) => void (draft.runePools.p1.energy = 3));
    empower(game, unit!);
    resolveAll(game);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    const keywords = keywordsOf(game.state, game.defs, unit!, providers);
    expect(keywords).toContainEqual({ id: "deflect", value: 1 });
    expect(keywords).toContainEqual({ id: "shield", value: 3 });
  });

  it("cannot be Empowered without 3 Energy", () => {
    const game = makeGame({ p1: { base: [ascetic.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", ascetic.id);
    game.edit((draft) => void (draft.runePools.p1.energy = 2));
    expect(rejectionOf(() => activate(game, unit!)).code).toBe("cannot_pay_cost");
  });
});
