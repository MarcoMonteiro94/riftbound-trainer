import { describe, expect, it } from "vitest";
import { handToTrash } from "./lot-330/helpers";
import { DEFAULT_RULES, getMight, projectState, type CardInstanceId } from "@/lib/sim/engine";
import {
  answer,
  becomeField,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  probeSpell,
  resolveAll,
  setExhausted,
  setPool,
  settle,
  unitDef,
  type Game,
} from "./lot-349/helpers";

/* ---------------------------------------------------------------- */
/*  Helpers                                                         */
/* ---------------------------------------------------------------- */

const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

const hall = free("Abandoned Hall");
const empyrean = free("The Empyrean");
const ride = free("Ride The Wind");
const student = free("Ravenbloom Student");
const diana = free("Diana - No Longer Human");
const lux = free("Lux - Illuminated");
const revna = free("Revna the Lorekeeper");
const library = free("Forgotten Library");
const prefect = free("Ravenbloom Prefect");
const emberMonk = free("Ember Monk");
const freeMirror = free("Mirror Image");
const monument = free("Forgotten Monument");
const harmless = probeSpell("test-harmless", "Test Harmless", { kind: "gainXp", amount: 3 });
const paidFour = probeSpell(
  "test-paid-four",
  "Test Paid Four",
  { kind: "gainXp", amount: 0 },
  { energyCost: 4 },
);
const paidFive = probeSpell(
  "test-paid-five",
  "Test Paid Five",
  { kind: "gainXp", amount: 0 },
  { energyCost: 5 },
);
const cheap = probeSpell("test-cheap", "Test Cheap", { kind: "gainXp", amount: 0 });
const fillers = Array<string>(12).fill(cheap.def.id);

const extraScripts = [harmless.script, paidFour.script, paidFive.script, cheap.script];
const extraDefs = [harmless.def, paidFour.def, paidFive.def, cheap.def];

/** Plays Ride The Wind from hand and answers its unit and destination choices. */
function playRide(game: Game, unitId: CardInstanceId, destination: string | CardInstanceId) {
  game.play(ride.id);
  if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([unitId]);
  expect(game.state.pendingDecision?.kind).toBe("chooseLocation");
  game.decide(destination);
}

/* ---------------------------------------------------------------- */
/*  420.4.a: Abandoned Hall + Ride The Wind                         */
/* ---------------------------------------------------------------- */

describe("420.4.a: Abandoned Hall + Ride The Wind", () => {
  const defs = defsOf(hall, empyrean, ride, student, ...extraDefs);
  const stage = (from: "base" | "battlefield") => {
    const game = makeGame(
      {
        p1: { base: [empyrean.id], hand: [ride.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      extraScripts,
    );
    becomeField(game, 0, "Abandoned Hall", "p1");
    const [empId] = namedIn(game, "p1", "base", empyrean.id);
    if (from === "battlefield") placeAt(game, 0, "p1", [empId!]);
    return { game, empId: empId!, field: game.state.battlefields[0]!.card };
  };

  it("moving The Empyrean into the Hall: the spell resolves first, then it gets +1 Might (8 -> 9)", () => {
    const { game, empId, field } = stage("base");
    expect(mightOf(game, empId)).toBe(8);
    playRide(game, empId, field);
    // 420.4.a: the trigger is not on the chain while the spell is waiting; the unit has not moved yet.
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items.map((item) => item.kind)).toEqual(["card"]);
    expect(game.state.battlefields[0]!.units).not.toContain(empId);
    expect(mightOf(game, empId)).toBe(8);

    settle(game);
    // The spell resolved (the unit is at the Hall), and only now the trigger asks its "may".
    expect(game.state.battlefields[0]!.units).toContain(empId);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    expect(game.state.chain.items.at(-1)).toMatchObject({
      kind: "ability",
      abilityId: "onSpellPlayedMayBuffUnit",
      sourceId: field,
      origin: "triggered",
    });
    answer(game, true);
    resolveAll(game);
    expect(mightOf(game, empId)).toBe(9);
  });

  it("moving The Empyrean out of the Hall: the trigger finds no unit here, so no +1 (8 stays 8)", () => {
    const { game, empId } = stage("battlefield");
    expect(mightOf(game, empId)).toBe(8);
    playRide(game, empId, "base");
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.battlefields[0]!.units).toContain(empId);

    settle(game);
    expect(game.state.players.p1.base).toContain(empId);
    expect(game.state.battlefields[0]!.units).not.toContain(empId);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    resolveAll(game);
    expect(mightOf(game, empId)).toBe(8);
  });
});

/* ---------------------------------------------------------------- */
/*  When you play a spell: the other affected cards                 */
/* ---------------------------------------------------------------- */

describe("when you play a spell: triggers wait for the spell to resolve (420.4.a)", () => {
  const defs = defsOf(student, diana, lux, revna, library, prefect, ...extraDefs);

  it.each([
    ["Ravenbloom Student", student, 1],
    ["Diana - No Longer Human", diana, 2],
  ] as const)("%s gets its Might only after the spell resolved", (_name, buffCard, amount) => {
    const game = makeGame(
      {
        p1: { base: [buffCard.id], hand: [harmless.def.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      extraScripts,
    );
    const [unitId] = namedIn(game, "p1", "base", buffCard.id);
    const base = mightOf(game, unitId!);
    game.play(harmless.def.id);
    // The spell is on the chain and has not resolved; no trigger yet.
    expect(game.state.chain.items).toHaveLength(1);
    expect(game.state.pendingTriggers).toEqual([]);
    expect(mightOf(game, unitId!)).toBe(base);

    game.passBoth();
    // The spell resolved (XP 3); the trigger is now on the chain and has not resolved.
    expect(game.state.players.p1.xp).toBe(3);
    expect(game.state.chain.items.map((item) => item.kind)).toEqual(["ability"]);
    expect(game.state.chain.items[0]).toMatchObject({
      origin: "triggered",
      controller: "p1",
    });
    expect(mightOf(game, unitId!)).toBe(base);

    game.passBoth();
    expect(game.state.chain.items).toEqual([]);
    expect(mightOf(game, unitId!)).toBe(base + amount);
  });

  it("Lux - Illuminated reads the spell's printed cost after it left the chain", () => {
    const expensive = makeGame(
      {
        p1: { base: [lux.id], hand: [paidFive.def.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      extraScripts,
    );
    const [luxId] = namedIn(expensive, "p1", "base", lux.id);
    setPool(expensive, 5);
    const base = mightOf(expensive, luxId!);
    expensive.play(paidFive.def.id);
    expect(expensive.state.pendingTriggers).toEqual([]);
    expensive.passBoth();
    expect(expensive.state.chain.items.map((item) => item.kind)).toEqual(["ability"]);
    expensive.passBoth();
    expect(mightOf(expensive, luxId!)).toBe(base + 3);

    const cheapGame = makeGame(
      {
        p1: { base: [lux.id], hand: [cheap.def.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      extraScripts,
    );
    const [luxCheap] = namedIn(cheapGame, "p1", "base", lux.id);
    cheapGame.play(cheap.def.id);
    cheapGame.passBoth();
    expect(cheapGame.state.chain.items).toEqual([]);
    expect(mightOf(cheapGame, luxCheap!)).toBe(base);
  });

  it("Revna the Lorekeeper reads the paid cost after the spell left the chain", () => {
    const game = makeGame(
      {
        p1: { base: [revna.id], hand: [paidFour.def.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      extraScripts,
    );
    const [revnaId] = namedIn(game, "p1", "base", revna.id);
    setExhausted(game, revnaId!, true);
    setPool(game, 4);
    game.play(paidFour.def.id);
    expect(game.state.pendingTriggers).toEqual([]);
    expect(game.state.cards[revnaId!]!.exhausted).toBe(true);

    game.passBoth();
    // The spell resolved and is in the trash; the trigger is on the chain but not resolved.
    expect(game.state.chain.items.map((item) => item.kind)).toEqual(["ability"]);
    expect(game.state.cards[revnaId!]!.exhausted).toBe(true);
    game.passBoth();
    expect(game.state.cards[revnaId!]!.exhausted).toBe(false);
  });

  it("Revna does not trigger when the spell paid less than 4", () => {
    const game = makeGame(
      {
        p1: { base: [revna.id], hand: [cheap.def.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      extraScripts,
    );
    const [revnaId] = namedIn(game, "p1", "base", revna.id);
    setExhausted(game, revnaId!, true);
    game.play(cheap.def.id);
    game.passBoth();
    expect(game.state.chain.items).toEqual([]);
    expect(game.state.cards[revnaId!]!.exhausted).toBe(true);
  });

  it("Forgotten Library reads the paid cost after the spell left the chain", () => {
    const game = makeGame(
      { p1: { hand: [paidFour.def.id], mainDeck: fillers }, p2: { mainDeck: fillers } },
      defs,
      extraScripts,
    );
    becomeField(game, 0, "Forgotten Library", "p1");
    const field = game.state.battlefields[0]!.card;
    setPool(game, 4);
    game.play(paidFour.def.id);
    expect(game.state.pendingTriggers).toEqual([]);
    expect(game.state.chain.items.map((item) => item.kind)).toEqual(["card"]);

    game.passBoth();
    expect(game.state.chain.items).toHaveLength(1);
    expect(game.state.chain.items[0]).toMatchObject({
      kind: "ability",
      sourceId: field,
      origin: "triggered",
    });
    // Predict 1 asks which card to keep on top.
    game.passBoth();
    expect(game.state.pendingDecision?.kind).toBe("chooseObjects");
    game.decide([]);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", cheap.def.id)).toHaveLength(0);
  });
});

/* ---------------------------------------------------------------- */
/*  Source read at the end of the resolution                        */
/* ---------------------------------------------------------------- */

describe("the trigger source is read when the spell finishes resolving", () => {
  const killOne = probeSpell("test-kill", "Test Kill", {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "kill", target: { bound: "target" } },
    ],
  } as never);
  const bounceOne = probeSpell("test-bounce", "Test Bounce", {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "returnToHand", target: { bound: "target" } },
    ],
  } as never);
  const defs = defsOf(student, ride, ...extraDefs, killOne.def, bounceOne.def);
  const scripts = [...extraScripts, killOne.script, bounceOne.script];

  it("a spell that kills the source during resolution means no trigger", () => {
    const game = makeGame(
      {
        p1: { base: [student.id], hand: [killOne.def.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      scripts,
    );
    const [studentId] = namedIn(game, "p1", "base", student.id);
    game.play(killOne.def.id);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([studentId!]);
    settle(game);
    expect(game.state.chain.items).toEqual([]);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p1", "base", student.id)).toHaveLength(0);
  });

  it("a spell that returns the source to hand during resolution means no trigger", () => {
    const game = makeGame(
      {
        p1: { base: [student.id], hand: [bounceOne.def.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      scripts,
    );
    const [studentId] = namedIn(game, "p1", "base", student.id);
    game.play(bounceOne.def.id);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([studentId!]);
    settle(game);
    expect(game.state.chain.items).toEqual([]);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p1", "hand", student.id)).toHaveLength(1);
  });

  it("a spell that moves the source to another board location still triggers", () => {
    const game = makeGame(
      { p1: { base: [student.id], hand: [ride.id], mainDeck: fillers }, p2: { mainDeck: fillers } },
      defs,
      scripts,
    );
    const [studentId] = namedIn(game, "p1", "base", student.id);
    const base = mightOf(game, studentId!);
    const field = game.state.battlefields[0]!.card;
    playRide(game, studentId!, field);
    expect(game.state.pendingTriggers).toEqual([]);
    game.passBoth();
    expect(game.state.battlefields[0]!.units).toContain(studentId!);
    expect(game.state.chain.items.map((item) => item.kind)).toEqual(["ability"]);
    game.passBoth();
    expect(mightOf(game, studentId!)).toBe(base + 1);
  });
});

/* ---------------------------------------------------------------- */
/*  359.3.e.10: no instruction executed still counts as played       */
/* ---------------------------------------------------------------- */

describe("359.3.e.10: a spell whose instructions cannot execute is still played", () => {
  const shot = probeSpell("test-shot", "Test Shot", {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 2 },
    ],
  } as never);
  const sacrifice = probeSpell(
    "test-sacrifice",
    "Test Sacrifice",
    {
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
        { kind: "kill", target: { bound: "target" } },
      ],
    } as never,
    { keywords: [{ id: "reaction" }] },
  );
  const poro = free("Daring Poro");
  const defs = defsOf(student, poro, shot.def, sacrifice.def, cheap.def);
  const scripts = [shot.script, sacrifice.script, cheap.script];

  it("the target is killed in response; the spell resolves doing nothing and the trigger still fires", () => {
    const game = makeGame(
      {
        p1: { base: [student.id], hand: [shot.def.id], mainDeck: fillers },
        p2: { base: [poro.id], hand: [sacrifice.def.id], mainDeck: fillers },
      },
      defs,
      scripts,
    );
    const [studentId] = namedIn(game, "p1", "base", student.id);
    const [poroId] = namedIn(game, "p2", "base", poro.id);
    const base = mightOf(game, studentId!);
    placeAt(game, 0, "p2", [poroId!]);
    game.play(shot.def.id);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([poroId!]);
    // p1 passes; p2 answers with the Reaction and kills the only target.
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(sacrifice.def.id, { seat: "p2" });
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([poroId!]);
    game.apply({ type: "passPriority", seat: "p2" });
    resolveAll(game);
    expect(game.state.chain.items).toEqual([]);
    expect(game.state.pendingDecision).toBeNull();
    expect(mightOf(game, studentId!)).toBe(base + 1);
  });
});

/* ---------------------------------------------------------------- */
/*  Repeat, Flow, Hidden, spell played by effect, copies            */
/* ---------------------------------------------------------------- */

describe("the card is still readable after resolution: Repeat, Flow, Hidden, effects and copies", () => {
  const poro = free("Daring Poro");
  const repeater = probeSpell(
    "test-repeat",
    "Test Repeat",
    { kind: "gainXp", amount: 1 },
    { keywords: [{ id: "repeat", value: { energy: 0 } }] },
  );
  const flowSpell = probeSpell(
    "test-flow",
    "Test Flow",
    { kind: "gainXp", amount: 3 },
    { keywords: [{ id: "flow", value: { energy: 0 } }] },
  );
  const hiddenSpell = probeSpell(
    "test-hidden",
    "Test Hidden",
    { kind: "gainXp", amount: 0 },
    { keywords: [{ id: "hidden" }] },
  );
  const caster = unitDef("test-caster", 2, { name: "Test Caster" });
  const casterScript = {
    name: "Test Caster",
    abilities: [
      {
        id: "castsFromTrash",
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: {
          kind: "playCardFrom",
          from: "trash",
          filter: { type: "spell" },
          cost: { ignore: { all: true } },
          afterPlay: "banish",
        },
      },
    ],
  };
  const model = unitDef("test-model", 3, { name: "Test Model" });
  const modelScript = {
    name: "Test Model",
    abilities: [
      {
        id: "modelPlayXp",
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: { kind: "gainXp", amount: 5 },
      },
    ],
  };
  const defs = defsOf(
    student,
    emberMonk,
    poro,
    repeater.def,
    flowSpell.def,
    hiddenSpell.def,
    caster,
    model,
    monument,
    freeMirror,
    ...extraDefs,
  );
  const scripts = [
    ...extraScripts,
    repeater.script,
    flowSpell.script,
    hiddenSpell.script,
    casterScript,
    modelScript,
  ];

  it("Repeat executes twice but the card-played trigger fires once", () => {
    const game = makeGame(
      {
        p1: { base: [student.id], hand: [repeater.def.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      scripts,
    );
    const [studentId] = namedIn(game, "p1", "base", student.id);
    const base = mightOf(game, studentId!);
    game.play(repeater.def.id);
    if (game.state.pendingDecision?.kind === "yesNo") answer(game, true);
    expect(game.state.pendingTriggers).toEqual([]);
    game.passBoth();
    expect(game.state.players.p1.xp).toBe(2);
    expect(game.state.chain.items).toHaveLength(1);
    game.passBoth();
    expect(game.state.chain.items).toEqual([]);
    expect(mightOf(game, studentId!)).toBe(base + 1);
  });

  it("Flow: the spell is banished and the trigger still sees it as a spell", () => {
    const game = makeGame(
      {
        p1: { base: [student.id], hand: [flowSpell.def.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      scripts,
    );
    const [studentId] = namedIn(game, "p1", "base", student.id);
    const [spellId] = namedIn(game, "p1", "hand", flowSpell.def.id);
    handToTrash(game, spellId!, "p1");
    const base = mightOf(game, studentId!);
    const [flowId] = namedIn(game, "p1", "trash", flowSpell.def.id);
    game.apply({ type: "playCard", seat: "p1", cardId: flowId! });
    expect(game.state.pendingTriggers).toEqual([]);
    game.passBoth();
    expect(namedIn(game, "p1", "banishment", flowSpell.def.id)).toHaveLength(1);
    expect(game.state.chain.items).toHaveLength(1);
    game.passBoth();
    expect(mightOf(game, studentId!)).toBe(base + 1);
  });

  it("Hidden: playing the facedown spell keeps its facedown origin for the trigger", () => {
    const game = makeGame(
      {
        p1: { base: [emberMonk.id], hand: [hiddenSpell.def.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      scripts,
    );
    const [monkId] = namedIn(game, "p1", "base", emberMonk.id);
    const [spellId] = namedIn(game, "p1", "hand", hiddenSpell.def.id);
    becomeField(game, 0, "Forgotten Monument", "p1");
    const field = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    game.apply({ type: "hide", seat: "p1", cardId: spellId!, battlefieldId: field });
    game.edit((draft) => {
      draft.turn.number = 2;
      draft.turn.turnPlayer = "p1";
      draft.turn.phase = "main";
      draft.chain.priority = "p1";
    });
    const hidden = game.state.battlefields[0]!.facedown!;
    // Still hidden from the opponent until it is played.
    expect(JSON.stringify(projectState(game.state, "p2"))).not.toContain(hiddenSpell.def.id);
    const base = mightOf(game, monkId!);
    const played = game.apply({ type: "playCard", seat: "p1", cardId: hidden });
    // The internal trigger-timing event never reaches the public event stream.
    expect(played.events.some((event) => event.kind === ("cardResolved" as string))).toBe(false);
    expect(game.state.pendingTriggers).toEqual([]);
    game.passBoth();
    // Only the monk's trigger is on the chain; it has not resolved yet.
    expect(game.state.chain.items).toHaveLength(1);
    expect(game.state.chain.items[0]).toMatchObject({ origin: "triggered" });
    expect(mightOf(game, monkId!)).toBe(base);
    game.passBoth();
    expect(mightOf(game, monkId!)).toBe(base + 2);
  });

  it("a spell played by an effect triggers only after that spell resolves", () => {
    const game = makeGame(
      {
        p1: { base: [student.id], hand: [caster.id, harmless.def.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      scripts,
    );
    const [studentId] = namedIn(game, "p1", "base", student.id);
    const [castSpellId] = namedIn(game, "p1", "hand", harmless.def.id);
    handToTrash(game, castSpellId!, "p1");
    const base = mightOf(game, studentId!);
    game.play(caster.id);
    // The caster resolved at once; only its Play Effect is on the chain.
    expect(game.state.pendingTriggers).toEqual([]);
    expect(game.state.chain.items.map((item) => item.kind)).toEqual(["ability"]);
    game.passBoth();
    // The Play Effect played the spell from the trash; it waits on the chain, unresolved.
    expect(game.state.chain.items.map((item) => item.kind)).toEqual(["card"]);
    expect(game.state.pendingTriggers).toEqual([]);
    expect(mightOf(game, studentId!)).toBe(base);
    game.passBoth();
    // The spell resolved: XP from its effect, and the trigger waits on the chain.
    expect(game.state.players.p1.xp).toBe(3);
    expect(game.state.chain.items.map((item) => item.kind)).toEqual(["ability"]);
    expect(mightOf(game, studentId!)).toBe(base);
    game.passBoth();
    expect(mightOf(game, studentId!)).toBe(base + 1);
  });

  it("a copied token does not get the copied card's play effects (still reads its play-time definition)", () => {
    const game = makeGame(
      {
        p1: { base: [model.id], hand: [freeMirror.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      scripts,
    );
    const [modelId] = namedIn(game, "p1", "base", model.id);
    game.play(freeMirror.id);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([modelId!]);
    resolveAll(game);
    const token = namedIn(game, "p1", "base", model.id).find((id) => game.state.cards[id]!.token);
    expect(token).toBeDefined();
    expect(game.state.cards[token!]!.defId).toBe(model.id);
    expect(game.state.players.p1.xp ?? 0).toBe(0);
  });
});
