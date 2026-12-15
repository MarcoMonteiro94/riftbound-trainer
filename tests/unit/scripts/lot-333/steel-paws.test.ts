import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordValue, legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const paws = free("Steel Paws");
const defs = defsOf(paws);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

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

describe("Steel Paws: [Deflect]. [Empower] [7]. [Empowered][>] I have +7 Might.", () => {
  it("is registered with Deflect, Empower [7] and the Empowered Might bonus", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Steel Paws")).toBe(true);
    expect(CARD_SCRIPTS["Steel Paws"]!.keywords).toMatchObject([
      { id: "deflect" },
      { id: "empower", value: { energy: 7 } },
      { id: "empowered" },
    ]);
  });

  it("has 0 Might and Deflect 1, then +7 Might while Empowered", () => {
    const game = makeGame({ p1: { base: [paws.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", paws.id);
    expect(mightOf(game, unit!)).toBe(0);
    expect(keywordValue(game.state, game.defs, unit!, "deflect", providers)).toBe(1);
    game.edit((draft) => void (draft.runePools.p1.energy = 7));
    empower(game, unit!);
    resolveAll(game);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(mightOf(game, unit!)).toBe(7);
  });

  it("cannot be Empowered without 7 Energy", () => {
    const game = makeGame({ p1: { base: [paws.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", paws.id);
    game.edit((draft) => void (draft.runePools.p1.energy = 6));
    expect(rejectionOf(() => activate(game, unit!)).code).toBe("cannot_pay_cost");
  });
});
