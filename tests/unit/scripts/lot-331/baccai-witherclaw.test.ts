import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const baccai = free("Baccai Witherclaw");
const vengeance = free("Vengeance");
const bodyRune = free("Body Rune");
const defs = defsOf(baccai, vengeance, bodyRune);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function activateEmpower(game: Game, sourceId: string) {
  const intent = legalIntents(game.state, "p1", game.defs).find(
    (candidate) =>
      candidate.type === "activateAbility" &&
      candidate.sourceId === sourceId &&
      candidate.abilityId === "kw:empower:0",
  );
  expect(intent).toBeDefined();
  return game.apply(intent!);
}

function killBaccai(empowered: boolean) {
  const game = makeGame(
    {
      p1: {
        base: [baccai.id],
        hand: [vengeance.id],
        runeDeck: [bodyRune.id, bodyRune.id, bodyRune.id],
      },
    },
    defs,
  );
  const [unit] = namedIn(game, "p1", "base", baccai.id);
  if (empowered) {
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.universal = 2;
    });
    activateEmpower(game, unit!);
    resolveAll(game);
  }
  game.play(vengeance.id);
  resolveAll(game);
  return game;
}

describe("Baccai Witherclaw", () => {
  it("is registered with Empower [1][A][A], +2 Might when Empowered and the conditional Deathknell", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Baccai Witherclaw")).toBe(true);
    expect(CARD_SCRIPTS["Baccai Witherclaw"]!.keywords).toMatchObject([
      { id: "empower", value: { energy: 1, power: ["A", "A"] } },
      { id: "empowered" },
      {
        id: "deathknell",
        ability: {
          trigger: { condition: { kind: "sourceEmpowered" } },
          effect: { kind: "channel", amount: 2, exhausted: true },
        },
      },
    ]);
  });

  it("has 4 Might and gains +2 Might while Empowered", () => {
    const game = makeGame({ p1: { base: [baccai.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", baccai.id);
    expect(mightOf(game, unit!)).toBe(4);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.universal = 2;
    });
    activateEmpower(game, unit!);
    resolveAll(game);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(mightOf(game, unit!)).toBe(6);
  });

  it("channels 2 runes exhausted when it dies while Empowered", () => {
    const game = killBaccai(true);
    expect(namedIn(game, "p1", "trash", baccai.id)).toHaveLength(1);
    expect(game.state.players.p1.runeDeck).toHaveLength(1);
    const channeled = namedIn(game, "p1", "base", bodyRune.id);
    expect(channeled).toHaveLength(2);
    for (const id of channeled) expect(game.state.cards[id]!.exhausted).toBe(true);
  });

  it("does not channel when it dies while not Empowered", () => {
    const game = killBaccai(false);
    expect(namedIn(game, "p1", "trash", baccai.id)).toHaveLength(1);
    expect(game.state.players.p1.runeDeck).toHaveLength(3);
    expect(namedIn(game, "p1", "base", bodyRune.id)).toHaveLength(0);
  });
});
