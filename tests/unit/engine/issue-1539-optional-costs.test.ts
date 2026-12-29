import { describe, expect, it } from "vitest";
import { getMight, moveCard, type CardDefinition } from "@/lib/sim/engine";
import {
  def,
  defsOf,
  makeGame,
  namedIn,
  setPool,
  toBattlefield,
  answer,
  type Game,
} from "../scripts/lot-336/helpers";

const freeUnit = (id: string, might = 3): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
});
const freeGear = (id: string): CardDefinition => ({
  id,
  name: id,
  type: "gear",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
});

type Step =
  | boolean
  | readonly string[]
  | ((decision: { options?: readonly unknown[] }) => boolean | string[]);

function resolveWith(game: Game, answers: readonly Step[]) {
  let index = 0;
  for (let guard = 0; guard < 60; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "orderItems") {
        answer(game, [...(decision.options as string[])]);
        continue;
      }
      if (index >= answers.length) {
        throw new Error(`No answer for pending ${decision.kind}`);
      }
      const step = answers[index++]!;
      const value = typeof step === "function" ? step(decision) : step;
      answer(game, Array.isArray(value) ? [...value] : (value as boolean));
      continue;
    }
    if (game.state.chain.items.length === 0) {
      expect(index).toBe(answers.length);
      return;
    }
    game.passBoth();
  }
  throw new Error("The play did not settle");
}

const friendlyA = freeUnit("friendly-a");
const friendlyB = freeUnit("friendly-b");
const enemyA = freeUnit("enemy-a", 5);
const enemyB = freeUnit("enemy-b", 5);
const gearA = freeGear("gear-a");
const gearB = freeGear("gear-b");

const EVERYTHING = defsOf(friendlyA, friendlyB, enemyA, enemyB, gearA, gearB);

function rich(game: Game) {
  setPool(game, 12, { fury: 3, chaos: 3, body: 3, order: 3, calm: 3, mind: 3 });
}

describe("#1539: other optional Energy/Power additional costs with 2+ targets", () => {
  it("Call to Glory still ignores its cost with 2 targets and an empty pool when the buff is spent", () => {
    const call = def("Call to Glory");
    const defs = { ...EVERYTHING, [call.id]: call };
    const game = makeGame({ p1: { hand: [call.id], base: [friendlyA.id, friendlyB.id] } }, defs);
    const target = game.state.players.p1.base[0]!;
    game.edit((draft) => {
      draft.cards[target]!.counters = { buff: 1 };
    });
    setPool(game, 0);
    game.play(call.id);
    resolveWith(game, [[target], true]);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[target]!.counters).toBeUndefined();
    expect(getMight(game.state, game.defs, target)).toBe(6);
  });

  it("Blast Corps Cadet asks which unit to deal 2 to with 2 targets when paid", () => {
    const cadet = def("Blast Corps Cadet");
    const defs = { ...EVERYTHING, [cadet.id]: cadet };
    const paid = makeGame({ p1: { hand: [cadet.id] }, p2: { base: [enemyA.id, enemyB.id] } }, defs);
    rich(paid);
    const victims = paid.state.players.p2.base;
    for (const id of victims) toBattlefield(paid, id);
    paid.play(cadet.id);
    const decision = paid.state.pendingDecision;
    expect(decision).toMatchObject({ kind: "yesNo" });
    answer(paid, true);
    // The trigger's target choice offers both enemies at the battlefield.
    resolveWith(paid, [[victims[0]!]]);
    expect(paid.state.cards[victims[0]!]!.damage).toBe(2);
    expect(paid.state.cards[victims[1]!]!.damage ?? 0).toBe(0);

    const unpaid = makeGame(
      { p1: { hand: [cadet.id] }, p2: { base: [enemyA.id, enemyB.id] } },
      defs,
    );
    rich(unpaid);
    const victims2 = unpaid.state.players.p2.base;
    for (const id of victims2) toBattlefield(unpaid, id);
    unpaid.play(cadet.id);
    resolveWith(unpaid, [false]);
    expect(unpaid.state.cards[victims2[0]!]!.damage ?? 0).toBe(0);
  });

  it("Frostcoat Cub chooses among 2+ units to give -2 Might when paid", () => {
    const cub = def("Frostcoat Cub");
    const defs = { ...EVERYTHING, [cub.id]: cub };
    const paid = makeGame({ p1: { hand: [cub.id], base: [friendlyA.id, friendlyB.id] } }, defs);
    rich(paid);
    const units = paid.state.players.p1.base;
    paid.play(cub.id);
    answer(paid, true);
    resolveWith(paid, [[units[0]!]]);
    expect(getMight(paid.state, paid.defs, units[0]!)).toBe(1);

    const unpaid = makeGame({ p1: { hand: [cub.id], base: [friendlyA.id, friendlyB.id] } }, defs);
    rich(unpaid);
    const units2 = unpaid.state.players.p1.base;
    unpaid.play(cub.id);
    resolveWith(unpaid, [false]);
    expect(getMight(unpaid.state, unpaid.defs, units2[0]!)).toBe(3);
  });

  it("Gust Monk chooses among 2+ cards in trash and 2+ units when paid", () => {
    const monk = def("Gust Monk");
    const defs = { ...EVERYTHING, [monk.id]: monk };
    const game = makeGame(
      {
        p1: {
          hand: [monk.id],
          base: [friendlyA.id, friendlyB.id],
          mainDeck: [friendlyA.id, friendlyB.id],
        },
      },
      defs,
    );
    rich(game);
    const deckIds = [...game.state.players.p1.mainDeck];
    game.edit((draft) => {
      for (const id of deckIds) moveCard(draft, id, { zone: "trash", seat: "p1" });
    });
    expect(game.state.players.p1.trash).toHaveLength(2);
    game.play(monk.id);
    answer(game, true);
    resolveWith(game, [(d) => [d.options![0]! as string], (d) => [d.options![0]! as string]]);
    expect(game.state.players.p1.banishment).toHaveLength(1);
  });

  it("Masa, Crashing Thunder chooses among 2+ enemy units at a battlefield when paid", () => {
    const masa = def("Masa, Crashing Thunder");
    const defs = { ...EVERYTHING, [masa.id]: masa };
    const paid = makeGame({ p1: { hand: [masa.id] }, p2: { base: [enemyA.id, enemyB.id] } }, defs);
    rich(paid);
    const enemies = paid.state.players.p2.base;
    for (const id of enemies) toBattlefield(paid, id);
    paid.play(masa.id);
    answer(paid, true);
    resolveWith(paid, [[enemies[0]!]]);
    expect(paid.state.cards[enemies[0]!]!.stunned).toBe(true);
    expect(paid.state.cards[enemies[1]!]!.stunned ?? false).toBe(false);

    const unpaid = makeGame(
      { p1: { hand: [masa.id] }, p2: { base: [enemyA.id, enemyB.id] } },
      defs,
    );
    rich(unpaid);
    const enemies2 = unpaid.state.players.p2.base;
    for (const id of enemies2) toBattlefield(unpaid, id);
    unpaid.play(masa.id);
    resolveWith(unpaid, [false]);
    expect(unpaid.state.cards[enemies2[0]!]!.stunned ?? false).toBe(false);
  });

  it("Akshan - Mischievous chooses among 2+ enemy gears when paid", () => {
    const akshan = def("Akshan - Mischievous");
    const defs = { ...EVERYTHING, [akshan.id]: akshan };
    const paid = makeGame({ p1: { hand: [akshan.id] }, p2: { base: [gearA.id, gearB.id] } }, defs);
    rich(paid);
    const gears = paid.state.players.p2.base;
    paid.play(akshan.id);
    answer(paid, true);
    resolveWith(paid, [[gears[0]!]]);
    expect(paid.state.cards[gears[0]!]!.controller).toBe("p1");
    expect(paid.state.cards[gears[1]!]!.controller).toBe("p2");

    const unpaid = makeGame(
      { p1: { hand: [akshan.id] }, p2: { base: [gearA.id, gearB.id] } },
      defs,
    );
    rich(unpaid);
    const gears2 = unpaid.state.players.p2.base;
    unpaid.play(akshan.id);
    resolveWith(unpaid, [false]);
    expect(unpaid.state.cards[gears2[0]!]!.controller).toBe("p2");
  });

  it("Nami - Headstrong chooses among 2+ enemy units when paid", () => {
    const nami = def("Nami - Headstrong");
    const defs = { ...EVERYTHING, [nami.id]: nami };
    const paid = makeGame({ p1: { hand: [nami.id] }, p2: { base: [enemyA.id, enemyB.id] } }, defs);
    rich(paid);
    const enemies = paid.state.players.p2.base;
    paid.play(nami.id);
    answer(paid, true);
    resolveWith(paid, [[enemies[0]!]]);
    expect(paid.state.cards[enemies[0]!]!.stunned).toBe(true);
    expect(paid.state.cards[enemies[1]!]!.stunned ?? false).toBe(false);

    const unpaid = makeGame(
      { p1: { hand: [nami.id] }, p2: { base: [enemyA.id, enemyB.id] } },
      defs,
    );
    rich(unpaid);
    const enemies2 = unpaid.state.players.p2.base;
    unpaid.play(nami.id);
    resolveWith(unpaid, [false]);
    expect(unpaid.state.cards[enemies2[0]!]!.stunned ?? false).toBe(false);
  });

  it("Seraphine's optional discount still pays an unpayable targeted spell with 2+ targets", () => {
    const seraphine = def("Seraphine - Starry-Eyed Songstress");
    const singers = Array.from({ length: 3 }, (_, i) => freeUnit(`singer-${i}`, 1));
    const spell: CardDefinition = {
      id: "targeted-spell",
      name: "Targeted Spell",
      type: "spell",
      domains: ["mind"],
      energyCost: 2,
      powerCost: [],
      tags: [],
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "t" },
          { kind: "stun", target: { bound: "t" } },
        ],
      },
    };
    const defs = defsOf(seraphine, spell, ...singers, enemyA, enemyB);
    const game = makeGame(
      {
        p1: {
          legend: seraphine.id,
          hand: [spell.id],
          base: singers.map((s) => s.id),
        },
        p2: { base: [enemyA.id, enemyB.id] },
      },
      defs,
    );
    setPool(game, 0);
    game.play(spell.id);
    // Choose the first enemy as the target, then accept Seraphine's discount.
    const target = namedIn(game, "p2", "base", enemyA.id)[0]!;
    resolveWith(game, [[target], true]);
    expect(game.state.cards[target]!.stunned).toBe(true);
    expect(game.state.cards[game.state.players.p1.legendZone[0]!]!.exhausted).toBe(true);
  });
});
