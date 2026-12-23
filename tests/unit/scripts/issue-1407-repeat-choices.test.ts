import { describe, expect, it } from "vitest";
import { botInput, botRng, heuristicBot } from "@/lib/sim/ai";
import { getCardCatalog } from "@/lib/sim/cards/catalog";
import { earlierChoices, executionLabel } from "@/lib/sim/client/decision";
import {
  projectState,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  defsOf,
  driveWith,
  dummy,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  resolveAll,
  rune,
  setPool,
  spellDef,
  type Game,
} from "./lot-487/helpers";

/* ---------------------------------------------------------------- */
/*  A tabela (820.2)                                                */
/* ---------------------------------------------------------------- */

/** Uma linha: o que se escolhe ao jogar e o que se escolhe na resolução, por execução. */
interface Choices {
  readonly play: readonly string[];
  readonly resolution: readonly string[];
}

const GRANTS = "grants [Repeat] to other spells (the granted spell uses its own row)";

/** Todas as cartas do catálogo com [Repeat] no texto. Carta nova: acrescente a linha. */
const TABLE: Record<string, Choices | typeof GRANTS> = {
  "Bellows Breath": { play: ["target first", "target others"], resolution: [] },
  "Blood Rush": { play: ["target unit"], resolution: [] },
  "Bonds of Strength": { play: ["target units"], resolution: [] },
  "Called Shot": { play: [], resolution: ["looked card chosen"] },
  "Curtain Call": {
    play: ["mode", "target battlefieldUnit", "target baseUnit", "target weakened"],
    resolution: [],
  },
  "Danger Zone": { play: [], resolution: [] },
  "Desert's Call": { play: [], resolution: [] },
  "Double Trouble": { play: [], resolution: ["looked card chosen"] },
  "Downstage Dramatics": { play: [], resolution: [] },
  "Existential Dread": { play: ["target unit"], resolution: [] },
  "Feral Strength": { play: ["target target"], resolution: [] },
  "Frigid Touch": { play: ["target unit"], resolution: [] },
  "Hard Bargain": { play: ["target spell"], resolution: ["its controller pays or not"] },
  "Lux - Light of Demacia": GRANTS,
  "Marai Spire": GRANTS,
  "Marching Orders": { play: ["target friendly", "target enemy"], resolution: [] },
  "Piercing Light": { play: ["target first", "target second"], resolution: [] },
  "Rocket Barrage": { play: ["mode", "target unit", "target gear"], resolution: [] },
  "Square Up": { play: ["target unit"], resolution: [] },
  "Syndra - Transcendent": GRANTS,
  "Temporal Portal": GRANTS,
  Temptation: { play: ["target enemy"], resolution: ["resolution destinationUnit"] },
  "The Academy": GRANTS,
  "Thwonk!": { play: ["target unit"], resolution: [] },
  "Upstage Comedy": { play: ["target unit"], resolution: [] },
};

/** Lê as escolhas do script: ao jogar (modo, alvos) e na resolução. */
function choicesOf(effect: unknown): Choices {
  const play: string[] = [];
  const resolution: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return void node.forEach(walk);
    if (typeof node !== "object" || node === null) return;
    const step = node as Record<string, unknown>;
    if (step.kind === "chooseMode") play.push("mode");
    else if (step.kind === "choose" && step.when === "resolution") {
      resolution.push(`resolution ${String(step.bind)}`);
    } else if (step.kind === "choose" || step.kind === "split") {
      play.push(`target ${String(step.bind)}`);
    } else if (step.kind === "chooseFromLooked") resolution.push("looked card chosen");
    else if (step.kind === "counter" && step.unlessPays !== undefined) {
      resolution.push("its controller pays or not");
    } else if (step.kind === "may" || step.kind === "payToDo" || step.kind === "chooseOption") {
      resolution.push(String(step.kind));
    }
    Object.values(step).forEach(walk);
  };
  walk(effect);
  return { play, resolution };
}

const printed = getCardCatalog().filter((card) => JSON.stringify(card).includes("[Repeat"));

describe("#1407: the [Repeat] cards of the catalog and when each choice is made (820.2)", () => {
  it("lists every card that cites [Repeat] (a new one needs a row)", () => {
    expect(printed.map((card) => card.name).sort()).toEqual(Object.keys(TABLE).sort());
  });

  it.each(Object.keys(TABLE))("%s", (name) => {
    const row = TABLE[name]!;
    const type = printed.find((card) => card.name === name)!.type;
    if (row === GRANTS) return expect(type).not.toBe("spell");
    expect(type).toBe("spell");
    expect(choicesOf(CARD_SCRIPTS[name]!.effect)).toEqual(row);
  });
});

/* ---------------------------------------------------------------- */
/*  Piercing Light                                                  */
/* ---------------------------------------------------------------- */

const light = free("Piercing Light");
const brutish = free("Dunebreaker");
const warded: CardDefinition = { ...dummy("warded", 9), keywords: [{ id: "deflect" }] };
const tough = dummy("tough", 9);
const frail = dummy("frail", 2);

const power = (game: Game) =>
  Object.values(game.state.runePools.p1.power).reduce((sum, value) => sum + value, 0);
const damage = (game: Game, id: CardInstanceId) => game.state.cards[id]?.damage;
const itemTargets = (game: Game) => game.state.chain.items.at(-1)!.frame!.targets;

/** p1 with Piercing Light, `fury` Fury Power and 2 Energy; `enemies` of p2 at battlefield 0. */
function staged(enemies: readonly CardDefinition[], fury: number) {
  const game = makeGame(
    { p1: { hand: [light.id] }, p2: { base: enemies.map((card) => card.id) } },
    defsOf(light, rune, ...enemies),
  );
  const ids = enemies.map(
    (card, index) =>
      namedIn(game, "p2", "base", card.id)[
        enemies.slice(0, index).filter((other) => other.id === card.id).length
      ]!,
  );
  placeAt(game, 0, "p2", ids);
  setPool(game, 2, { fury });
  return { game, ids };
}

describe("#1407: Piercing Light chooses the repeat as it is played (820.2, 809.1.c)", () => {
  it("two different targets: both are on the Chain before it resolves", () => {
    const { game, ids } = staged([tough, frail, brutish], 1);
    const [a, b, c] = ids;
    game.play(light.id);
    game.decide([a!]);
    game.decide([b!]);
    answer(game, true);
    expect(game.state.pendingDecision!.params).toMatchObject({ execution: 2, earlier: [a, b] });
    game.decide([c!]);
    expect(game.state.pendingDecision!.params).toMatchObject({ execution: 2 });
    game.decide([a!]);
    expect(game.state.chain.items.at(-1)!.status).toBe("finalized");
    expect(itemTargets(game)).toEqual({ first: [a], second: [b], "first#2": [c], "second#2": [a] });
    // The opponent reads every choice before answering; nothing is pending for them.
    expect(projectState(game.state, "p2").chain.items.at(-1)!.frame!.targets).toEqual(
      itemTargets(game),
    );
    resolveAll(game);
    expect(damage(game, a!)).toBe(4);
    expect(damage(game, c!)).toBe(2);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("the same target twice is dealt 2 twice", () => {
    const { game, ids } = staged([tough, brutish], 1);
    const [a] = ids;
    game.play(light.id);
    game.decide([a!]);
    game.decide([]);
    answer(game, true);
    game.decide([a!]);
    game.decide([]);
    resolveAll(game);
    expect(damage(game, a!)).toBe(4);
  });

  it("Deflect in one choice costs one Power, in both two", () => {
    const one = staged([warded, tough], 2);
    one.game.play(light.id);
    one.game.decide([one.ids[0]!]);
    one.game.decide([]);
    answer(one.game, true);
    // Its "up to one other" would be the warded unit again: no Power, not offered.
    // 2 Fury: one for Repeat, one for the single choice of the warded unit.
    expect(power(one.game)).toBe(0);
    expect(one.game.state.chain.items.at(-1)!.paidCost!.power).toHaveLength(2);

    const two = staged([warded, tough], 3);
    two.game.play(light.id);
    two.game.decide([two.ids[0]!]);
    two.game.decide([]);
    answer(two.game, true);
    two.game.decide([two.ids[0]!]);
    two.game.decide([]);
    expect(two.game.state.chain.items.at(-1)!.paidCost!.power).toHaveLength(3);
    expect(power(two.game)).toBe(0);
  });

  it("a choice whose Deflect cannot be paid is not offered", () => {
    // 3 Fury: Repeat takes one and the first warded choice one; one is left for it.
    const rich = staged([warded, tough], 3);
    const [w, t] = rich.ids;
    rich.game.play(light.id);
    expect(optionsOf(rich.game)).toEqual([w, t]);
    rich.game.decide([w!]);
    rich.game.decide([]);
    answer(rich.game, true);
    expect(optionsOf(rich.game)).toEqual([w, t]);

    // 2 Fury: nothing is left, so the only option is the other unit (taken as the only one).
    const tight = staged([warded, tough], 2);
    tight.game.play(light.id);
    tight.game.decide([tight.ids[0]!]);
    tight.game.decide([]);
    answer(tight.game, true);
    expect(tight.game.state.pendingDecision).toBeNull();
    expect(itemTargets(tight.game)["first#2"]).toEqual([tight.ids[1]]);

    // 1 Fury: the warded unit is offered; once chosen, Repeat cannot be paid.
    const poor = staged([warded, tough], 1);
    poor.game.play(light.id);
    poor.game.decide([poor.ids[0]!]);
    poor.game.decide([]);
    // "Yes" is not viable, so the question is answered "no" on its own.
    expect(poor.game.state.pendingDecision).toBeNull();
    expect(poor.game.state.chain.items.at(-1)!.paidCost!.power).toHaveLength(1);

    // No Fury: the warded unit is not offered at all.
    const broke = staged([warded, tough, brutish], 0);
    broke.game.play(light.id);
    expect(optionsOf(broke.game)).toEqual([broke.ids[1], broke.ids[2]]);
  });

  it("a target that leaves only drops its own execution's part (359.3.e)", () => {
    const kill = spellDef("test-kill", "Test Kill");
    const script = {
      name: "Test Kill",
      abilities: [],
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "u" },
          { kind: "kill", target: { bound: "u" } },
        ],
      },
    };
    const game = makeGame(
      { p1: { hand: [light.id] }, p2: { base: [tough.id, brutish.id], hand: [kill.id] } },
      defsOf(light, rune, tough, brutish, kill),
      [script],
    );
    const [a] = namedIn(game, "p2", "base", tough.id);
    const [b] = namedIn(game, "p2", "base", brutish.id);
    placeAt(game, 0, "p2", [a!, b!]);
    setPool(game, 2, { fury: 1 });
    game.play(light.id);
    game.decide([a!]);
    game.decide([]);
    answer(game, true);
    game.decide([b!]);
    game.decide([]);
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(kill.id, { seat: "p2" });
    game.decide([a!]);
    resolveAll(game);
    expect(damage(game, b!)).toBe(2);
  });

  it("each choice triggers 'when you choose me' once (383.4.b.2)", () => {
    const watcher: CardDefinition = {
      ...dummy("watcher", 9),
      abilities: [
        {
          id: "chosen",
          kind: "triggered",
          trigger: { event: "targeted", filter: { self: true } },
          effect: { kind: "draw", amount: 1 },
        },
      ],
    };
    const game = makeGame(
      {
        p1: { hand: [light.id], mainDeck: [tough.id, tough.id, tough.id] },
        p2: { base: [watcher.id], mainDeck: [tough.id, tough.id, tough.id] },
      },
      defsOf(light, rune, watcher, tough),
    );
    const [w] = namedIn(game, "p2", "base", watcher.id);
    placeAt(game, 0, "p2", [w!]);
    setPool(game, 2, { fury: 1 });
    const hand = () => game.state.players.p2.hand.length;
    const before = hand();
    game.play(light.id);
    // The only unit is taken without a decision (355.10.d.2); the yes/no is the only one.
    answer(game, true);
    // Two choices of the same unit: two triggers, ordered by their controller.
    expect(game.state.pendingDecision).toMatchObject({ kind: "orderItems", seat: "p2" });
    game.decide([...game.state.pendingDecision!.options]);
    while (game.state.chain.items.length > 0 && game.state.chain.priority !== null) {
      game.apply({ type: "passPriority", seat: game.state.chain.priority });
    }
    expect(game.state.chain.items).toHaveLength(0);
    expect(hand()).toBe(before + 2);
  });
});

/* ---------------------------------------------------------------- */
/*  Rocket Barrage and Hidden                                       */
/* ---------------------------------------------------------------- */

const barrage = free("Rocket Barrage");
const curtain = free("Curtain Call");
const bow = free("Recurve Bow");

const rebuttal = free("Rebuttal");

describe("#1407: new choices remake every execution (753, 820.2)", () => {
  it("Rebuttal asks again for both executions of Piercing Light", () => {
    const game = makeGame(
      {
        p1: { hand: [light.id], base: [] },
        p2: { hand: [rebuttal.id], base: [tough.id, brutish.id] },
      },
      defsOf(light, rebuttal, rune, tough, brutish),
    );
    const [a] = namedIn(game, "p2", "base", tough.id);
    const [b] = namedIn(game, "p2", "base", brutish.id);
    placeAt(game, 0, "p2", [a!, b!]);
    setPool(game, 2, { fury: 1 });
    game.edit((draft) => {
      draft.runePools.p2.energy = 10;
      draft.runePools.p2.power.mind = 2;
      draft.runePools.p2.universal = 1;
    });
    game.play(light.id);
    game.decide([a!]);
    game.decide([]);
    answer(game, true);
    game.decide([a!]);
    game.decide([]);
    const spell = game.state.chain.items.at(-1)!.sourceId!;
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(rebuttal.id);
    const asked: unknown[] = [];
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.options.includes(spell)) return [spell];
      asked.push(decision.params.execution);
      return decision.options.includes(b!) ? [b!] : [];
    });
    expect(asked.filter((execution) => execution === 2).length).toBeGreaterThan(0);
    expect(damage(game, a!)).toBe(0);
    expect(damage(game, b!)).toBe(4);
  });
});

describe("#1407: what the second choice tells each player", () => {
  it("names the execution and what was chosen, only to who decides", () => {
    const { game, ids } = staged([tough, brutish], 1);
    game.play(light.id);
    game.decide([ids[0]!]);
    game.decide([]);
    answer(game, true);
    const own = projectState(game.state, "p1").pendingDecision!;
    expect(executionLabel(own)).toBe("2nd execution");
    expect(earlierChoices(own, () => "Tough")).toBe("Already chosen: Tough.");
    expect(projectState(game.state, "p2").pendingDecision?.params.earlier).toBeUndefined();
  });
});

describe("#1407: the bot does not aim the repeat at what the first execution kills", () => {
  it("picks another unit for the second execution", () => {
    const { game, ids } = staged([frail, dummy("weak", 1)], 1);
    const [dying, other] = ids;
    game.play(light.id);
    game.decide([dying!]);
    game.decide([]);
    answer(game, true);
    const input = botInput(game.state, "p1", game.defs, {
      rng: botRng(1, "p1", game.state.seq),
    });
    expect(heuristicBot.choose(input)).toMatchObject({ type: "decide", answer: [other] });
  });
});

describe("#1407: 'Choose one' chooses a mode for each execution (820.2.a)", () => {
  it("Rocket Barrage: deal 4 first, kill a gear second, both chosen as it is played", () => {
    const game = makeGame(
      { p1: { hand: [barrage.id] }, p2: { base: [tough.id, bow.id] } },
      defsOf(barrage, rune, tough, bow),
    );
    const [unit] = namedIn(game, "p2", "base", tough.id);
    const [gear] = namedIn(game, "p2", "base", bow.id);
    setPool(game, 4, { mind: 1 });
    game.play(barrage.id);
    game.decide(["0"]);
    answer(game, true);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseMode",
      params: { execution: 2 },
    });
    game.decide(["1"]);
    const item = game.state.chain.items.at(-1)!;
    expect(item.status).toBe("finalized");
    expect(item.frame!.modes).toEqual([0]);
    expect(item.frame!.repeatModes).toEqual([[1]]);
    expect(item.frame!.targets).toEqual({ unit: [unit], "gear#2": [gear] });
    resolveAll(game);
    expect(damage(game, unit!)).toBe(4);
    expect(namedIn(game, "p2", "trash", bow.id)).toHaveLength(1);
    expect(game.state.pendingDecision).toBeNull();
  });
});

describe("#1407: each execution of Curtain Call takes a mode not chosen yet (820.2.a)", () => {
  it("does not offer the mode of the first execution to the second", () => {
    const game = makeGame(
      { p1: { hand: [curtain.id] }, p2: { base: [tough.id] } },
      defsOf(curtain, rune, tough),
    );
    placeAt(game, 0, "p2", namedIn(game, "p2", "base", tough.id));
    setPool(game, 6, { fury: 3, mind: 3, chaos: 3, body: 3, calm: 3, order: 3 });
    game.play(curtain.id);
    game.decide(["0"]);
    answer(game, true);
    answer(game, false);
    answer(game, false);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode" });
    expect(game.state.pendingDecision!.options).not.toContain("0");
  });
});

describe("#1407: from face down the repeat's choices stay at its battlefield (811.1.d.2)", () => {
  // No printed card is both [Hidden] and [Repeat]; a granted [Repeat] reaches one.
  const spell: CardDefinition = {
    ...spellDef("hidden-zap", "Hidden Zap"),
    keywords: [{ id: "hidden" }, { id: "repeat", value: { energy: 1 } }],
  };
  const script = {
    name: "Hidden Zap",
    abilities: [],
    keywords: [{ id: "repeat", value: { energy: 1 } }],
    effect: {
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "u" },
        { kind: "deal", target: { bound: "u" }, amount: 1 },
      ],
    },
  };

  it("offers only the units there to both executions", () => {
    const game = makeGame(
      { p1: { hand: [spell.id] }, p2: { base: [tough.id, brutish.id, frail.id] } },
      defsOf(spell, tough, brutish, frail),
      [script],
    );
    const [a] = namedIn(game, "p2", "base", tough.id);
    const [b] = namedIn(game, "p2", "base", brutish.id);
    const [away] = namedIn(game, "p2", "base", frail.id);
    placeAt(game, 0, "p1", []);
    placeAt(game, 0, "p2", [a!, b!]);
    const [zap] = namedIn(game, "p1", "hand", spell.id);
    game.edit((draft) => {
      draft.players.p1.hand = [];
      draft.battlefields[0]!.facedown = zap!;
      draft.battlefields[0]!.hiddenOnTurn = draft.turn.number - 1;
      draft.battlefields[0]!.controller = "p1";
    });
    setPool(game, 1);
    game.apply({ type: "playCard", seat: "p1", cardId: zap! });
    expect(optionsOf(game)).toEqual([a, b]);
    expect(optionsOf(game)).not.toContain(away);
    game.decide([a!]);
    answer(game, true);
    expect(optionsOf(game)).toEqual([a, b]);
    game.decide([b!]);
    resolveAll(game);
    expect([damage(game, a!), damage(game, b!)]).toEqual([1, 1]);
  });
});
