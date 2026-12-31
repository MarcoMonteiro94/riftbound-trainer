import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, replay, type CardInstanceId } from "@/lib/sim/engine";
import { playMatch, randomBot } from "@/lib/sim/ai";
import {
  findTournamentDeck,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
} from "@/lib/sim/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  probeSpell,
  resolveAll,
  setPool,
  settle,
  unitDef,
  type Game,
} from "../scripts/lot-349/helpers";

const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

const victim = probeSpell(
  "test-victim",
  "Test Victim",
  { kind: "gainXp", amount: 3 },
  { energyCost: 2 },
);
const harmless = probeSpell("test-harmless", "Test Harmless", { kind: "gainXp", amount: 3 });
const fillers = Array<string>(12).fill(harmless.def.id);

const watcher = unitDef("test-watcher", 2, { name: "Test Watcher" });
const watcherScript = {
  name: "Test Watcher",
  abilities: [
    {
      id: "watchSpell",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { type: "spell" } },
      effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
    },
  ],
};

const student = free("Ravenbloom Student");
const defy = free("Defy");
const duo = free("Dangerous Duo");
const ram = def("Battering Ram");
const heron = free("Astral Heron");
const darius = free("Darius - Trifarian");

const baseDefs = [victim.def, harmless.def, watcher, student, defy, duo, ram, heron, darius];
const scripts = [victim.script, harmless.script, watcherScript];
const defs = defsOf(...baseDefs);

/* ---------------------------------------------------------------- */
/*  420.4.b: Finalized counts (counters, Legion, discounts) even      */
/*  when the spell is Countered; 420.4.a.1: its triggers do not fire  */
/* ---------------------------------------------------------------- */

function countered(game: Game) {
  game.play(victim.def.id); // p1
  if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([]);
  game.apply({ type: "passPriority", seat: "p1" });
  game.play(defy.id, { seat: "p2" });
  if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([]);
  resolveAll(game);
}

describe("420.4.a.1 / 420.4.b: a Countered spell does not trigger plays but still counts as Finalized", () => {
  const stage = () =>
    makeGame(
      {
        p1: { base: [student.id], hand: [victim.def.id, duo.id, ram.id], mainDeck: fillers },
        p2: { hand: [defy.id], mainDeck: fillers },
      },
      defs,
      scripts,
    );

  it("does not trigger 'when you play a spell', yet counts the card played and Finalized", () => {
    const game = stage();
    const [studentId] = namedIn(game, "p1", "base", student.id);
    const base = mightOf(game, studentId!);
    setPool(game, 10);
    countered(game);
    expect(game.state.chain.items).toEqual([]);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.pendingTriggers).toEqual([]);
    expect(mightOf(game, studentId!)).toBe(base);
    expect(game.state.players.p1.xp ?? 0).toBe(0);
    // 420.4.b: the Counterspell itself and the Countered spell were both Finalized.
    expect(game.state.turnCounters.cardPlayed.p1).toMatchObject({ total: 1, spell: 1 });
    expect(game.state.turnCounters.cardPlayed.p2).toMatchObject({ total: 1, spell: 1 });
    expect(
      game.state.finalizedThisTurn.p1.some(
        (id) => id !== null && game.state.cards[id]?.defId === victim.def.id,
      ),
    ).toBe(true);
  });

  it("Legion sees the Countered card as played (Dangerous Duo triggers)", () => {
    const game = stage();
    setPool(game, 10);
    countered(game);
    const [studentId] = namedIn(game, "p1", "base", student.id);
    const base = mightOf(game, studentId!);
    game.play(duo.id);
    // Legion is active: the unit resolves and its Play Effect asks for a unit to get +2 Might.
    settle(game);
    expect(game.state.pendingDecision?.kind).toBe("chooseObjects");
    expect(game.state.chain.items.length).toBeGreaterThanOrEqual(1);
    answerDecision(game, [studentId!]);
    resolveAll(game);
    expect(mightOf(game, studentId!)).toBe(base + 2);
  });

  it("Battering Ram costs 1 less for the Countered card (it costs 4, not 5)", () => {
    const game = stage();
    setPool(game, 10);
    countered(game);
    setPool(game, 4);
    game.play(ram.id);
    expect(namedIn(game, "p1", "base", ram.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
  });
});

function answerDecision(game: Game, value: readonly CardInstanceId[]) {
  const decision = game.state.pendingDecision!;
  expect(decision.kind).toBe("chooseObjects");
  game.decide([...value]);
}

/* ---------------------------------------------------------------- */
/*  Ordering of the triggers after the spell resolves (383.3.d)      */
/* ---------------------------------------------------------------- */

describe("ordering of the card-played triggers after the spell resolves", () => {
  it("Turn Player's triggers go on the chain before the opponent's (383.3.d.1)", () => {
    const stage = () =>
      makeGame(
        {
          p1: { base: [watcher.id], hand: [harmless.def.id], mainDeck: fillers },
          p2: { base: [watcher.id], mainDeck: fillers },
        },
        defs,
        scripts,
      );
    const game = stage();
    const [p1Watcher] = namedIn(game, "p1", "base", watcher.id);
    const [p2Watcher] = namedIn(game, "p2", "base", watcher.id);
    const p1Base = mightOf(game, p1Watcher!);
    const p2Base = mightOf(game, p2Watcher!);
    game.play(harmless.def.id);
    expect(game.state.pendingTriggers).toEqual([]);
    game.passBoth();
    // Spell resolved; both triggers went on the chain, Turn Player first.
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items.map((item) => [item.controller, item.kind])).toEqual([
      ["p1", "ability"],
      ["p2", "ability"],
    ]);
    game.passBoth(); // p2's trigger (newest) resolves first
    expect(mightOf(game, p2Watcher!)).toBe(p2Base + 1);
    expect(mightOf(game, p1Watcher!)).toBe(p1Base);
    game.passBoth();
    expect(mightOf(game, p1Watcher!)).toBe(p1Base + 1);
  });

  it("each resolved spell queues exactly one trigger per watcher (count matches the resolved spells)", () => {
    const game = makeGame(
      {
        p1: {
          base: [watcher.id],
          hand: [harmless.def.id, harmless.def.id, harmless.def.id],
          mainDeck: fillers,
        },
        p2: { base: [watcher.id], mainDeck: fillers },
      },
      defs,
      scripts,
    );
    const [p1Watcher] = namedIn(game, "p1", "base", watcher.id);
    const [p2Watcher] = namedIn(game, "p2", "base", watcher.id);
    const p1Base = mightOf(game, p1Watcher!);
    const p2Base = mightOf(game, p2Watcher!);
    let resolved = 0;
    let triggers = 0;
    for (let i = 0; i < 3; i += 1) {
      game.play(harmless.def.id);
      game.passBoth();
      resolved += 1;
      const queued = game.state.chain.items.filter((item) => item.kind === "ability");
      triggers += queued.length;
      expect(queued).toHaveLength(2);
      game.passBoth();
      game.passBoth();
      expect(game.state.chain.items).toEqual([]);
    }
    expect(resolved).toBe(3);
    expect(triggers).toBe(resolved * 2);
    expect(mightOf(game, p1Watcher!)).toBe(p1Base + 3);
    expect(mightOf(game, p2Watcher!)).toBe(p2Base + 3);
  });

  it("two triggers of the same player are ordered by that player (383.3.d)", () => {
    const game = makeGame(
      {
        p1: { base: [watcher.id, watcher.id], hand: [harmless.def.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      scripts,
    );
    const watchers = namedIn(game, "p1", "base", watcher.id);
    const bases = watchers.map((id) => mightOf(game, id));
    game.play(harmless.def.id);
    game.passBoth();
    expect(game.state.pendingDecision).toMatchObject({ kind: "orderItems", seat: "p1" });
    const options = game.state.pendingDecision!.options as string[];
    expect(options).toHaveLength(2);
    game.decide([...options]);
    expect(game.state.chain.items.every((item) => item.controller === "p1")).toBe(true);
    game.passBoth();
    game.passBoth();
    expect(watchers.map((id) => mightOf(game, id))).toEqual(bases.map((base) => base + 1));
  });
});

/* ---------------------------------------------------------------- */
/*  420.4.a with first/nth: Astral Heron and Darius on a spell       */
/* ---------------------------------------------------------------- */

describe("first/nth triggers on a spell use the play's own ordinal", () => {
  it("Astral Heron triggers on the first spell after it resolves, not on the second", () => {
    const game = makeGame(
      {
        p1: { base: [heron.id], hand: [harmless.def.id, harmless.def.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      scripts,
    );
    const [heronId] = namedIn(game, "p1", "base", heron.id);
    placeAt(game, 0, "p1", [heronId!]);
    game.play(harmless.def.id);
    expect(game.state.pendingTriggers).toEqual([]);
    game.passBoth();
    expect(game.state.chain.items).toHaveLength(1);
    expect(game.state.chain.items[0]).toMatchObject({
      origin: "triggered",
      abilityId: "firstCardNextDiscount",
      sourceId: heronId,
    });
    game.passBoth();
    expect(game.state.chain.items).toEqual([]);
    // Second card: the first-card trigger does not fire again.
    game.play(harmless.def.id);
    game.passBoth();
    expect(game.state.chain.items).toEqual([]);
  });

  it("Darius - Trifarian triggers on the second spell after both resolutions", () => {
    const game = makeGame(
      {
        p1: { base: [darius.id], hand: [harmless.def.id, harmless.def.id], mainDeck: fillers },
        p2: { mainDeck: fillers },
      },
      defs,
      scripts,
    );
    const [dariusId] = namedIn(game, "p1", "base", darius.id);
    const base = mightOf(game, dariusId!);
    game.play(harmless.def.id);
    game.passBoth();
    expect(game.state.chain.items).toEqual([]);
    expect(mightOf(game, dariusId!)).toBe(base);
    game.play(harmless.def.id);
    game.passBoth();
    expect(game.state.chain.items).toHaveLength(1);
    expect(game.state.chain.items[0]).toMatchObject({ abilityId: "secondCardBuffReady" });
    game.passBoth();
    expect(mightOf(game, dariusId!)).toBe(base + 2);
  });
});

/* ---------------------------------------------------------------- */
/*  Seeded matches with two decks whose cards have these triggers     */
/* ---------------------------------------------------------------- */

describe("seeded matches with trigger decks finish and replay deterministically", () => {
  it.each([101, 202])(
    "seed %i: two Abandoned Hall/Ravenbloom Student decks",
    (seed) => {
      const first = findTournamentDeck("irelia-blade-dancer")!;
      const second = findTournamentDeck("diana-scorn-of-the-moon")!;
      const triggerDefs = new Set(
        [
          "Abandoned Hall",
          "Ravenbloom Student",
          "Ride The Wind",
          "The Empyrean",
          "Star-Crossed",
          "Flash",
          "Gust",
        ].map((name) => `${name}`),
      );
      const fullDefs = {
        ...tournamentDeckDefinitions(first),
        ...tournamentDeckDefinitions(second),
      };
      const config = {
        seed,
        mode: "duel" as const,
        players: { p1: tournamentDeckConfig(first), p2: tournamentDeckConfig(second) },
      };
      const result = playMatch(
        config,
        fullDefs,
        { p1: randomBot, p2: randomBot },
        { maxSteps: 2500, botSeed: seed },
      );
      expect(result.finished).toBe(true);
      const replayed = replay(config, JSON.parse(JSON.stringify(result.log)), fullDefs);
      expect(hashState(replayed.state)).toBe(hashState(result.state));
      // The match actually exercised the affected triggers (a spell was played).
      const playedTriggerCard = replayed.events.some(
        (event) =>
          event.kind === "cardPlayed" &&
          [...triggerDefs].some((name) => fullDefs[event.defId]?.name === name),
      );
      expect(playedTriggerCard).toBe(true);
    },
    60_000,
  );
});
