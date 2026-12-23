import { describe, expect, it } from "vitest";
import {
  applyIntent,
  hashState,
  legalIntents,
  projectState,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
  type IntentInput,
  type Step,
} from "@/lib/sim/engine";
import { DECK_DEFS } from "../engine/fixtures/decks";
import { scenario } from "../scripts/harness";

/*
 * Accelerate (805), Repeat (820) e Show Off (832): a escolha opcional do passo 2
 * (yesNo guardado no item), o custo adicional do passo 3 e o efeito ligado (#61).
 */

const free = { domains: ["fury" as const], energyCost: 0, powerCost: [], tags: [] };

const RUNES = { "a-rune-fury": DECK_DEFS["a-rune-fury"]! };
const FURY_RUNES = (n: number) => Array<string>(n).fill("a-rune-fury");

const accelerator: CardDefinition = {
  id: "accelerator",
  name: "Accelerator",
  type: "unit",
  domains: ["fury"],
  energyCost: 5,
  powerCost: [],
  might: 3,
  keywords: [{ id: "accelerate" }],
  tags: [],
};

/** The `decide` intents `legalIntents` offers `seat` now. */
function decideOffers(state: GameState, defs: CardDefinitionMap) {
  return legalIntents(state, state.pendingDecision!.seat, defs).filter(
    (intent): intent is Extract<IntentInput, { type: "decide" }> => intent.type === "decide",
  );
}

/** Answers the pending decision the way `legalIntents` offers it. */
function answer(game: ReturnType<typeof scenario>, value: boolean | string[]) {
  // A set of objects is the same answer in any order.
  const key = (answer: unknown) =>
    JSON.stringify(Array.isArray(answer) ? [...answer].sort() : answer);
  const offer = decideOffers(game.state, game.defs).find(
    (intent) => key(intent.answer) === key(value),
  );
  if (!offer) throw new Error(`No legal answer ${JSON.stringify(value)}`);
  return game.apply(offer);
}

function unitOf(game: ReturnType<typeof scenario>, defId: string) {
  return Object.values(game.state.cards).find((card) => card.defId === defId)!;
}

describe("Accelerate (805)", () => {
  const setup = (runes = 6, defs: CardDefinitionMap = { accelerator }) =>
    scenario(
      { p1: { hand: ["accelerator"], runes: FURY_RUNES(runes) } },
      { ...RUNES, ...defs },
      [],
    );

  it("without paying, enters exhausted and costs only {5}", () => {
    const game = setup();
    game.play("accelerator", { payWith: exhaust(game, 5) });
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, false);
    expect(game.state.pendingDecision).toBeNull();
    expect(unitOf(game, "accelerator").exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    // Five runes were exhausted; the sixth stays ready.
    expect(readyRunes(game)).toBe(1);
  });

  it("paying {1}[C] more, costs {6, [R]} and enters ready", () => {
    const game = setup();
    game.play("accelerator", { payWith: exhaust(game, 5) });
    const question = game.state.pendingDecision!;
    expect(question.params).toMatchObject({
      keyword: "accelerate",
      cost: { energy: 6, power: ["C"] },
    });
    answer(game, true);
    expect(game.state.pendingDecision).toBeNull();
    const unit = unitOf(game, "accelerator");
    expect(unit.exhausted).toBe(false);
    // 6 Energy from exhausting, one rune recycled for its [R]: nothing is left ready.
    expect(readyRunes(game)).toBe(0);
    expect(game.state.runePools.p1).toMatchObject({ energy: 0 });
    expect(game.state.runePools.p1.power.fury).toBe(0);
  });

  it("is not offered when the cost cannot be paid", () => {
    const game = setup(5);
    game.play("accelerator", { payWith: exhaust(game, 5) });
    expect(game.state.pendingDecision).toBeNull();
    expect(unitOf(game, "accelerator").exhausted).toBe(true);
  });

  it("printed twice offers one choice (805.4)", () => {
    const twice: CardDefinition = {
      ...accelerator,
      keywords: [{ id: "accelerate" }, { id: "accelerate" }],
    };
    const game = setup(6, { accelerator: twice });
    game.play("accelerator", { payWith: exhaust(game, 5) });
    answer(game, true);
    // One question, one extra {1}[C]: the unit is ready and nothing else is asked.
    expect(game.state.pendingDecision).toBeNull();
    expect(unitOf(game, "accelerator").exhausted).toBe(false);
    expect(readyRunes(game)).toBe(0);
  });

  it("enters through a replacement of enterBoard, which another one competes with (805.6)", () => {
    const game = setup();
    game.play("accelerator", { payWith: exhaust(game, 5) });
    answer(game, true);
    // The replacement ended with the entry: nothing stays in the state.
    expect(game.state.replacements).toEqual([]);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = setup();
      game.play("accelerator", { payWith: exhaust(game, 5) });
      answer(game, true);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});

function exhaust(game: ReturnType<typeof scenario>, n: number) {
  return Object.values(game.state.cards)
    .filter((card) => card.owner === "p1" && card.defId === "a-rune-fury")
    .slice(0, n)
    .map((card) => ({ runeId: card.id, ability: "exhaust" as const }));
}

function readyRunes(game: ReturnType<typeof scenario>): number {
  return game.state.players.p1.base.filter(
    (id: CardInstanceId) =>
      game.state.cards[id]!.defId === "a-rune-fury" && !game.state.cards[id]!.exhausted,
  ).length;
}

const filler: CardDefinition = { ...free, id: "filler", name: "Filler", type: "unit", might: 1 };
const enemy: CardDefinition = { ...free, id: "enemy", name: "Enemy", type: "unit", might: 1 };

const draw1: Step = { kind: "draw", amount: 1 };

const repeater = (
  effect: Step,
  repeats: readonly number[] = [2],
  energyCost = 1,
): CardDefinition => ({
  ...free,
  id: "repeater",
  name: "Repeater",
  type: "spell",
  energyCost,
  effect,
  keywords: repeats.map((energy) => ({ id: "repeat" as const, value: { energy } })),
});

const exhaustEnemy: Step = {
  kind: "sequence",
  steps: [
    {
      kind: "choose",
      filter: { type: "unit", controller: "enemy" },
      count: { exact: 1 },
      bind: "t",
    },
    { kind: "exhaust", target: { bound: "t" } },
  ],
} as unknown as Step;

describe("Repeat (820)", () => {
  const setup = (spell: CardDefinition, runes = 6) =>
    scenario(
      {
        p1: {
          hand: ["repeater"],
          mainDeck: ["filler", "filler", "filler", "filler"],
          runes: FURY_RUNES(runes),
        },
        p2: { base: ["enemy", "enemy"] },
      },
      { ...RUNES, repeater: spell, filler, enemy },
      [],
    );
  const handSize = (game: ReturnType<typeof scenario>) => game.state.players.p1.hand.length;

  it("paid, executes the effect twice; unpaid, once", () => {
    const unpaid = setup(repeater(draw1));
    unpaid.play("repeater", { payWith: exhaust(unpaid, 1) });
    expect(unpaid.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(unpaid, false);
    unpaid.passBoth();
    expect(handSize(unpaid)).toBe(1);

    const paid = setup(repeater(draw1));
    paid.play("repeater", { payWith: exhaust(paid, 1) });
    expect(paid.state.pendingDecision!.params).toMatchObject({
      keyword: "repeat",
      cost: { energy: 3, power: [] },
    });
    answer(paid, true);
    expect(paid.state.pendingDecision).toBeNull();
    paid.passBoth();
    expect(handSize(paid)).toBe(2);
    expect(paid.state.pendingDecision).toBeNull();
  });

  it("each [Repeat] is its own choice and its own execution (separate instances)", () => {
    const game = setup(repeater(draw1, [1, 1]));
    game.play("repeater", { payWith: exhaust(game, 1) });
    answer(game, true);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, true);
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
    expect(handSize(game)).toBe(3);
  });

  it("the paid second execution asks for a new target (820.2)", () => {
    const game = setup(repeater(exhaustEnemy));
    const [first, second] = game.state.players.p2.base;
    game.play("repeater", { payWith: exhaust(game, 1) });
    // The first target is chosen as it is played.
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    answer(game, [first!]);
    answer(game, true);
    // 820.2: the second execution's target is chosen as it is played too.
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { execution: 2 },
    });
    answer(game, [second!]);
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
    expect(game.state.cards[first!]!.exhausted).toBe(true);
    expect(game.state.cards[second!]!.exhausted).toBe(true);
  });

  it("chooses the repeated execution's mode as it is played (820.2.a)", () => {
    const game = setup(
      repeater({ kind: "chooseMode", count: 1, modes: [draw1, { kind: "draw", amount: 2 }] }),
    );
    game.play("repeater", { payWith: exhaust(game, 1) });
    answer(game, ["0"]);
    answer(game, true);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseMode",
      params: { execution: 2 },
    });
    answer(game, ["1"]);
    game.passBoth();
    expect(handSize(game)).toBe(3);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("uses the repeated mode's targets and resumes identically after serialization", () => {
    const game = setup(repeater({ kind: "chooseMode", count: 1, modes: [draw1, exhaustEnemy] }));
    game.play("repeater", { payWith: exhaust(game, 1) });
    answer(game, ["0"]);
    answer(game, true);
    answer(game, ["1"]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    const [target] = game.state.players.p2.base;
    const checkpoint = JSON.parse(JSON.stringify(game.state)) as GameState;
    const result = answer(game, [target!]);
    expect(hashState(applyIntent(checkpoint, result.intent, game.defs).state)).toBe(
      hashState(game.state),
    );
    game.passBoth();
    expect(game.state.cards[target!]!.exhausted).toBe(true);
    expect(handSize(game)).toBe(1);
  });

  it("without paying, no new target is asked", () => {
    const game = setup(repeater(exhaustEnemy));
    const [first] = game.state.players.p2.base;
    game.play("repeater", { payWith: exhaust(game, 1) });
    answer(game, [first!]);
    answer(game, false);
    game.passBoth();
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.cards[first!]!.exhausted).toBe(true);
  });

  it("includes the selected target's Deflect in the optional total", () => {
    const game = scenario(
      { p1: { hand: ["repeater"], runes: FURY_RUNES(6) }, p2: { base: ["enemy"] } },
      {
        ...RUNES,
        repeater: repeater(exhaustEnemy),
        enemy: { ...enemy, keywords: [{ id: "deflect", value: 2 }] },
      },
      [],
    );
    game.play("repeater", {
      payWith: [
        ...exhaust(game, 1),
        ...exhaust(game, 2).map((entry) => ({ ...entry, ability: "recycle" as const })),
      ],
    });
    expect(game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      params: { cost: { energy: 3, power: ["A", "A"] } },
    });
    answer(game, true);
    // 809.1.c: the only unit is chosen again for the second execution: Deflect again.
    expect(game.state.chain.items.at(-1)!.paidCost!.power).toHaveLength(4);
    game.passBoth();
    expect(game.state.pendingDecision).toBeNull();
  });

  it("is not offered when it cannot be paid", () => {
    const game = setup(repeater(draw1), 1);
    game.play("repeater", { payWith: exhaust(game, 1) });
    expect(game.state.pendingDecision).toBeNull();
  });
});

const named = (n: string): CardDefinition => ({
  ...free,
  id: n,
  name: `Name ${n}`,
  type: "unit",
  might: 1,
});

const showOff = (count = 5, distinctNames = true): CardDefinition => ({
  ...free,
  id: "show",
  name: "Show",
  type: "spell",
  keywords: [
    {
      id: "showOff",
      showOff: {
        filter: { type: "unit" },
        count,
        ...(distinctNames ? { distinctNames: true } : {}),
      },
    },
  ],
  // The linked effect reads what was shown off: draws one card for each.
  effect: { kind: "draw", amount: { bound: "showedOff" } } as unknown as Step,
});

describe("Show Off (832)", () => {
  const NAMES = ["u1", "u2", "u3", "u4", "u5", "u6"];
  const setup = (p1: { base?: string[]; hand?: string[] }, spell = showOff()) =>
    scenario(
      {
        p1: {
          mainDeck: Array<string>(8).fill("filler"),
          ...p1,
          hand: ["show", ...(p1.hand ?? [])],
        },
      },
      {
        ...RUNES,
        show: spell,
        filler,
        twin: named("twin"),
        ...Object.fromEntries(NAMES.map((n) => [n, named(n)])),
      },
      [],
    );
  const ids = (game: ReturnType<typeof scenario>, ...defs: string[]) =>
    defs.map(
      (def) =>
        Object.values(game.state.cards).find(
          (card) =>
            card.defId === def && !game.state.cards[card.id] === false && card.owner === "p1",
        )!.id,
    );

  it("asks for a set of objects with different names, from the hand and the board", () => {
    const game = setup({ base: ["u1", "u2", "u3", "u4"], hand: ["u5", "u6"] });
    const result = game.play("show");
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, true);
    const choice = game.state.pendingDecision!;
    expect(choice).toMatchObject({
      kind: "chooseObjects",
      params: { min: 5, max: 5, distinctNames: true },
    });
    expect(choice.options).toHaveLength(6);
    void result;
    const picked = ids(game, "u1", "u2", "u3", "u5", "u6");
    const done = answer(game, picked);
    // The two hand cards are revealed to everybody (425).
    expect(done.events.filter((event) => event.kind === "revealed")).toHaveLength(2);
    game.passBoth();
    // The effect read the binding: five cards drawn on top of the two in hand.
    expect(game.state.players.p1.hand).toHaveLength(7);
  });

  it("only accepts sets with different names", () => {
    const game = setup({ base: ["u1", "u2", "u3", "u4", "twin", "twin"] });
    game.play("show");
    answer(game, true);
    const [u1, u2, u3, twinA, twinB] = ids(game, "u1", "u2", "u3", "twin", "twin");
    const twins = Object.values(game.state.cards)
      .filter((card) => card.defId === "twin")
      .map((card) => card.id);
    expect(twins).toHaveLength(2);
    void twinA;
    void twinB;
    const before = hashState(game.state);
    const offered = decideOffers(game.state, game.defs).map((intent) => intent.answer as string[]);
    expect(offered.length).toBeGreaterThan(0);
    // Every set legalIntents offers has five different names...
    for (const set of offered) {
      const names = set.map((id) => game.state.cards[id as CardInstanceId]!.defId);
      expect(new Set(names).size).toBe(5);
    }
    // ...and one with the same name twice is rejected, leaving the state as it was.
    const decision = game.state.pendingDecision!;
    expect(() =>
      game.apply({
        type: "decide",
        seat: "p1",
        decisionId: decision.id,
        answer: [u1, u2, u3, twins[0]!, twins[1]!],
      }),
    ).toThrow();
    expect(hashState(game.state)).toBe(before);
    expect(game.state.pendingDecision).not.toBeNull();
  });

  it("binds nothing when declined, and the effect still reads it", () => {
    const game = setup({ base: ["u1", "u2", "u3", "u4", "u5", "u6"] });
    game.play("show");
    answer(game, false);
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
    expect(game.state.players.p1.hand).toHaveLength(0);
  });

  it("without a set to pick it is still asked, and only declining is viable (128)", () => {
    // Five objects but only three different names.
    const game = setup({ base: ["u1", "u2", "twin", "twin", "twin"] });
    game.play("show");
    const question = game.state.pendingDecision!;
    expect(question).toMatchObject({ kind: "yesNo", seat: "p1", options: [false] });
    // The opponent cannot tell: it sees two options (a "you may" always does).
    expect(projectState(game.state, "p2").pendingDecision!.options).toEqual([null, null]);
    expect(decideOffers(game.state, game.defs).map((intent) => intent.answer)).toEqual([false]);
    answer(game, false);
    game.passBoth();
    expect(game.state.players.p1.hand).toHaveLength(0);
  });

  it("without 'different names', any set of the right size is valid", () => {
    const game = setup({ base: ["u1", "twin", "twin", "twin", "twin", "twin"] }, showOff(5, false));
    game.play("show");
    answer(game, true);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(game.state.pendingDecision!.params).not.toHaveProperty("distinctNames");
  });
});

describe("Show Off on a unit: its Play Effect reads the binding (832.1.c.1)", () => {
  const showUnit: CardDefinition = {
    ...free,
    id: "showUnit",
    name: "Show Unit",
    type: "unit",
    might: 2,
    keywords: [
      { id: "showOff", showOff: { filter: { type: "unit" }, count: 2, distinctNames: true } },
    ],
    abilities: [
      {
        id: "play",
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: { kind: "draw", amount: { bound: "showedOff" } } as unknown as Step,
      },
    ],
  };

  it("a token played by an effect binds Show Off to an empty set", () => {
    const maker: CardDefinition = {
      ...free,
      id: "maker",
      name: "Maker",
      type: "spell",
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "base" },
    };
    const token = { ...showUnit, id: "token:Recruit", name: "Recruit" };
    const game = scenario(
      { p1: { hand: ["maker"], mainDeck: ["filler", "filler"] } },
      { maker, "token:Recruit": token, filler },
      [],
    );
    game.play("maker");
    game.passBoth();
    game.passBoth();
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(game.state.players.p1.base).toHaveLength(1);
  });

  it("draws one card for each object shown", () => {
    const game = scenario(
      {
        p1: {
          hand: ["showUnit"],
          base: ["u1", "u2", "u3"],
          mainDeck: ["filler", "filler", "filler"],
        },
      },
      { ...RUNES, showUnit, filler, u1: named("u1"), u2: named("u2"), u3: named("u3") },
      [],
    );
    game.play("showUnit");
    answer(game, true);
    const [u1, u3] = Object.values(game.state.cards)
      .filter((card) => card.defId === "u1" || card.defId === "u3")
      .map((card) => card.id);
    answer(game, [u1!, u3!]);
    game.passBoth();
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.players.p1.hand).toHaveLength(2);
  });
});

describe("Accelerate competes with other replacements of the entry (805.6, 370–373)", () => {
  const chiller: CardDefinition = {
    ...free,
    id: "chiller",
    name: "Chiller",
    type: "gear",
    abilities: [
      {
        id: "chill",
        kind: "replacement",
        event: "enterBoard",
        filter: { type: "unit", controller: "friendly" },
        mode: "as",
        replaceWith: [{ kind: "modifyEntry", exhausted: true }],
      },
    ],
  };

  it("an entry replacement of the board applies together with the delayed one", () => {
    const game = scenario(
      { p1: { hand: ["accelerator"], base: ["chiller"], runes: FURY_RUNES(6) } },
      { ...RUNES, accelerator, chiller },
      [],
    );
    game.play("accelerator", { payWith: exhaust(game, 5) });
    answer(game, true);
    // Both replace the same event; the engine orders them by timestamp (#25): the delayed one is the newer.
    expect(unitOf(game, "accelerator").exhausted).toBe(false);
    expect(game.state.replacements.filter((effect) => effect.script?.printed !== true)).toEqual([]);
  });

  it("without Accelerate the board's replacement alone leaves the unit exhausted", () => {
    const game = scenario(
      { p1: { hand: ["accelerator"], base: ["chiller"], runes: FURY_RUNES(6) } },
      { ...RUNES, accelerator, chiller },
      [],
    );
    game.play("accelerator", { payWith: exhaust(game, 5) });
    answer(game, false);
    expect(unitOf(game, "accelerator").exhausted).toBe(true);
  });
});

describe("Scripted optional additional costs", () => {
  it("offers and charges modifyCost without a keyword", () => {
    const game = scenario(
      { p1: { hand: ["filler"], runes: FURY_RUNES(3) } },
      { ...RUNES, filler },
      [
        {
          name: "Filler",
          abilities: [
            {
              id: "optional",
              kind: "passive",
              effects: [
                {
                  affects: "self",
                  duration: "permanent",
                  op: { kind: "modifyCost", additional: { optional: true, cost: { energy: 2 } } },
                },
              ],
            },
          ],
        },
      ],
    );
    game.play("filler");
    expect(game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      params: { cost: { energy: 2, power: [] } },
    });
    answer(game, true);
    expect(readyRunes(game)).toBe(1);
    expect(game.state.pendingDecision).toBeNull();
  });
});

describe("Optional costs paid by non-rune Add abilities", () => {
  const battery: CardDefinition = {
    ...free,
    id: "battery",
    name: "Battery",
    type: "gear",
    abilities: [
      {
        id: "add",
        kind: "activated",
        keywords: [{ id: "reaction" }],
        cost: { exhaustSelf: true },
        effect: { kind: "add", energy: 3 },
      },
    ],
  };
  it("offers a yes paid by a public non-rune source when no runes can pay", () => {
    const game = scenario(
      { p1: { hand: ["repeater"], base: ["battery"], mainDeck: ["filler", "filler"] } },
      { repeater: repeater(draw1, [2], 0), battery, filler },
      [],
    );
    const source = game.state.players.p1.base[0]!;
    game.play("repeater");
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    const yes = decideOffers(game.state, game.defs).find((intent) => intent.answer === true)!;
    expect(yes.payWith).toEqual([{ sourceId: source, abilityId: "add" }]);
    game.apply(yes);
    expect(game.state.cards[source]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(1);
    game.passBoth();
    expect(game.state.players.p1.hand).toHaveLength(2);
  });

  it("does not use a hidden non-rune Add source", () => {
    const game = scenario(
      { p1: { hand: ["repeater", "battery"], mainDeck: ["filler", "filler"] } },
      { repeater: repeater(draw1, [2], 0), battery, filler },
      [],
    );
    game.play("repeater");
    expect(game.state.pendingDecision).toBeNull();
  });

  it("prefers runes over a non-rune Add source when both can pay", () => {
    const game = scenario(
      {
        p1: {
          hand: ["repeater"],
          base: ["battery"],
          mainDeck: ["filler", "filler"],
          runes: FURY_RUNES(2),
        },
      },
      { ...RUNES, repeater: repeater(draw1, [2], 0), battery, filler },
      [],
    );
    const source = game.state.players.p1.base[0]!;
    game.play("repeater");
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    const yes = decideOffers(game.state, game.defs).find((intent) => intent.answer === true)!;
    expect(yes.payWith).toEqual([
      { runeId: expect.any(String), ability: "exhaust" },
      { runeId: expect.any(String), ability: "exhaust" },
    ]);
    game.apply(yes);
    expect(game.state.cards[source]!.exhausted).toBe(false);
  });
});
