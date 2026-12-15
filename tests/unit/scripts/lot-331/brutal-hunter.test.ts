import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf, legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const hunter = free("Brutal Hunter");
const defs = defsOf(hunter);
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

describe("Brutal Hunter: [Empower] [3]. [Empowered][>] I have +2 Might and [Ganking].", () => {
  it("is registered with Empower [3] and the Empowered text", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Brutal Hunter")).toBe(true);
    expect(CARD_SCRIPTS["Brutal Hunter"]!.keywords).toMatchObject([
      { id: "empower", value: { energy: 3 } },
      { id: "empowered" },
    ]);
  });

  it("has 4 Might without Ganking and 6 Might with Ganking when Empowered", () => {
    const game = makeGame({ p1: { base: [hunter.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", hunter.id);
    expect(mightOf(game, unit!)).toBe(4);
    expect(hasGanking(game, unit!)).toBe(false);
    game.edit((draft) => void (draft.runePools.p1.energy = 3));
    empower(game, unit!);
    resolveAll(game);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(mightOf(game, unit!)).toBe(6);
    expect(hasGanking(game, unit!)).toBe(true);
  });

  it("cannot be empowered without 3 Energy", () => {
    const game = makeGame({ p1: { base: [hunter.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", hunter.id);
    game.edit((draft) => void (draft.runePools.p1.energy = 2));
    expect(rejectionOf(() => activateDirect(game, unit!)).code).toBe("cannot_pay_cost");
  });
});
