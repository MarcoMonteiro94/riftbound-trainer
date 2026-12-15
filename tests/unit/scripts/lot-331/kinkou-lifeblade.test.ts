import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf, legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const lifeblade = free("Kinkou Lifeblade");
const defs = defsOf(lifeblade);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);
const hasGanking = (game: Game, id: string) =>
  keywordsOf(game.state, game.defs, id as never, providers).some(({ id }) => id === "ganking");

function activateDirect(game: Game, sourceId: string) {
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

describe("Kinkou Lifeblade: [Empower] [2]. [Empowered][>] I have +1 Might and [Ganking].", () => {
  it("is registered with Empower [2] and the Empowered text", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Kinkou Lifeblade")).toBe(true);
    expect(CARD_SCRIPTS["Kinkou Lifeblade"]!.keywords).toMatchObject([
      { id: "empower", value: { energy: 2 } },
      { id: "empowered" },
    ]);
  });

  it("has 4 Might without Ganking and 5 Might with Ganking when Empowered", () => {
    const game = makeGame({ p1: { base: [lifeblade.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", lifeblade.id);
    expect(mightOf(game, unit!)).toBe(4);
    expect(hasGanking(game, unit!)).toBe(false);
    game.edit((draft) => void (draft.runePools.p1.energy = 2));
    empower(game, unit!);
    resolveAll(game);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(mightOf(game, unit!)).toBe(5);
    expect(hasGanking(game, unit!)).toBe(true);
  });

  it("cannot be empowered without 2 Energy or a second time", () => {
    const game = makeGame({ p1: { base: [lifeblade.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", lifeblade.id);
    expect(rejectionOf(() => activateDirect(game, unit!)).code).toBe("cannot_pay_cost");
    game.edit((draft) => void (draft.runePools.p1.energy = 4));
    empower(game, unit!);
    resolveAll(game);
    expect(rejectionOf(() => activateDirect(game, unit!)).code).toBe("condition_not_met");
  });
});
