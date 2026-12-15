import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const fae = free("Fae Dragon");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const buffOne = {
  id: "buffOne",
  name: "buffOne",
  type: "spell" as const,
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence" as const,
    steps: [
      {
        kind: "choose" as const,
        filter: { type: "unit" as const, controller: "friendly" as const },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "buff" as const, target: { bound: "unit" } },
    ],
  },
};
const stripBuff = {
  id: "stripBuff",
  name: "stripBuff",
  type: "spell" as const,
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "removeCounter" as const,
    target: { type: "unit" as const, controller: "friendly" as const },
    counter: "buff",
    amount: 1,
  },
};
const spender = {
  ...free("Vanguard Sergeant"),
  id: "spender",
  name: "spender",
  abilities: [
    {
      id: "spend",
      kind: "activated" as const,
      cost: { spendBuff: { filter: { type: "unit" as const, controller: "friendly" as const } } },
      effect: { kind: "draw" as const, amount: 1 },
    },
  ],
};
const gust = free("Gust");
const defs = defsOf(fae, sergeant, poro, buffOne, stripBuff, spender, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function drive(game: Game, picks: ReadonlyArray<readonly string[]>) {
  let index = 0;
  for (let guard = 0; guard < 60; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") {
        const choice = picks[index++] ?? [];
        game.decide([...choice]);
      } else if (decision.kind === "yesNo") {
        game.decide(true);
      } else {
        throw new Error(`Unexpected decision ${decision.kind}`);
      }
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The chain did not settle");
}

describe("Fae Dragon", () => {
  it("is registered with both triggered abilities", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Fae Dragon")).toBe(true);
    expect(CARD_SCRIPTS["Fae Dragon"]!.abilities).toHaveLength(2);
  });

  it("buffs up to four chosen friendly units when played", () => {
    const game = makeGame({ p1: { hand: [fae.id], base: [sergeant.id, poro.id] } }, defs);
    const [sergeantId] = namedIn(game, "p1", "base", sergeant.id);
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    game.play(fae.id);
    const decision = game.state.pendingDecision;
    expect(decision).toMatchObject({ kind: "chooseObjects" });
    const [faeId] = namedIn(game, "p1", "base", fae.id);
    drive(game, [[sergeantId!, poroId!]]);
    expect(mightOf(game, sergeantId!)).toBe(5);
    expect(mightOf(game, poroId!)).toBe(3);
    expect(mightOf(game, faeId!)).toBe(7);
    expect(game.state.cards[sergeantId!]!.counters).toEqual({ buff: 1 });
    expect(game.state.cards[faeId!]!.counters).toBeUndefined();
  });

  it("plays a Gold gear token exhausted when its controller spends a buff", () => {
    const game = makeGame(
      {
        p1: {
          base: [fae.id, sergeant.id, spender.id],
          hand: [buffOne.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    const [spenderId] = namedIn(game, "p1", "base", spender.id);
    game.play(buffOne.id);
    drive(game, [[unit!]]);
    expect(game.state.cards[unit!]!.counters).toEqual({ buff: 1 });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: spenderId!,
      abilityId: "spend",
    });
    drive(game, []);
    const gold = namedIn(game, "p1", "base", "token:Gold");
    expect(gold).toHaveLength(1);
    expect(game.state.cards[gold[0]!]).toMatchObject({ token: true, exhausted: true });
  });

  it("does not trigger when a buff is removed by an effect", () => {
    const game = makeGame(
      { p1: { base: [fae.id, sergeant.id], hand: [buffOne.id, stripBuff.id] } },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(buffOne.id);
    drive(game, [[unit!]]);
    game.play(stripBuff.id);
    resolveAll(game);
    expect(game.state.cards[unit!]!.counters).toBeUndefined();
    expect(namedIn(game, "p1", "base", "token:Gold")).toHaveLength(0);
  });
});
