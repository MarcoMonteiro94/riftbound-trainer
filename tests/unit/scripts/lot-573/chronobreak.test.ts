import { describe, expect, it } from "vitest";
import { assertConservation, hashState, type CardInstanceId } from "@/lib/sim/engine";
import { defsOf, driveWith, free, makeGame, namedIn, placeAt, setPool, unitDef } from "./helpers";

const chronobreak = free("Chronobreak");
const pawn = unitDef("chrono-pawn", 3);
const archer = unitDef("chrono-archer", 2);
const scout = unitDef("chrono-scout", 1);
const defs = defsOf(chronobreak, pawn, archer, scout);

type Game = ReturnType<typeof makeGame>;

interface StageOptions {
  /** Definition ids in p1's Base. */
  readonly base?: readonly string[];
  /** Definition ids moved from p1's Base to battlefield 0. */
  readonly battlefield?: readonly string[];
}

function stage({ base = [], battlefield = [] }: StageOptions = {}) {
  const allBase = base.length + battlefield.length === 0 ? [pawn.id] : [...base, ...battlefield];
  const game = makeGame({ p1: { hand: [chronobreak.id], base: allBase } }, defs);
  const onField = battlefield.map((defId) => {
    const [id] = namedIn(game, "p1", "base", defId);
    return id!;
  });
  if (onField.length > 0) placeAt(game, 0, "p1", onField);
  setPool(game, 6, { mind: 5, fury: 5 });
  game.edit((draft) => {
    draft.runePools.p1.universal = 5;
  });
  return { game, onField };
}

interface PlayOptions {
  readonly pay: number;
  /** Which units to choose for the banish, in the order clicked. */
  readonly pick?: (options: readonly CardInstanceId[], game: Game) => readonly CardInstanceId[];
  /** Which banished unit to play back next when there is a choice. */
  readonly order?: (options: readonly CardInstanceId[], game: Game) => CardInstanceId;
  /** Destination per replayed unit, in play order ("Same location" or "Base"). */
  readonly destinations?: readonly string[];
}

interface PlayTrace {
  readonly banishedChoices: {
    readonly options: readonly CardInstanceId[];
    readonly min: number;
    readonly max: number;
    readonly answer: readonly CardInstanceId[];
  }[];
  readonly orderChoices: {
    readonly options: readonly CardInstanceId[];
  }[];
  readonly destinations: string[];
}

function play(game: Game, options: PlayOptions): PlayTrace {
  const trace: PlayTrace = { banishedChoices: [], orderChoices: [], destinations: [] };
  let destination = 0;
  game.play(chronobreak.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseNumber") return options.pay;
    if (decision.kind === "chooseObjects") {
      const choices = decision.options as readonly CardInstanceId[];
      const action = (decision.params as { action?: string }).action;
      if (action === "banish") {
        const answer = options.pick
          ? [...options.pick(choices, game)]
          : choices.slice(0, options.pay);
        trace.banishedChoices.push({
          options: choices,
          min: (decision.params as { min: number }).min,
          max: (decision.params as { max: number }).max,
          answer,
        });
        return answer;
      }
      const next = options.order ? options.order(choices, game) : choices[0]!;
      trace.orderChoices.push({ options: choices });
      return [next];
    }
    if (decision.kind === "chooseOption") {
      const choice = options.destinations?.[destination] ?? "Base";
      destination += 1;
      trace.destinations.push(choice);
      return choice;
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return trace;
}

const unitIds = (game: Game, defId: string): CardInstanceId[] =>
  namedIn(game, "p1", "base", defId).concat(
    game.state.battlefields[0]!.units.filter((id) => game.state.cards[id]?.defId === defId),
  );

const exhaustedIn = (game: Game, zone: "base" | "battlefield", defId: string) => {
  const ids = zone === "base" ? namedIn(game, "p1", "base", defId) : namedInOnField(game, defId);
  return ids.length > 0 && ids.every((id) => game.state.cards[id]!.exhausted === true);
};

const namedInOnField = (game: Game, defId: string) =>
  game.state.battlefields[0]!.units.filter((id) => game.state.cards[id]?.defId === defId);

describe("Chronobreak: pay any Power; banish that many of your units, each is replayed to the same place or base.", () => {
  it("paying 0 banishes nothing and asks no destination", () => {
    const { game } = stage();
    const trace = play(game, { pay: 0 });
    expect(trace.banishedChoices).toHaveLength(0);
    expect(trace.destinations).toHaveLength(0);
    expect(unitIds(game, pawn.id)).toHaveLength(1);
    expect(game.state.cards[unitIds(game, pawn.id)[0]!]!.exhausted).toBe(false);
  });

  it("paying Power with no friendly units ends without error", () => {
    const game = makeGame({ p1: { hand: [chronobreak.id] } }, defs);
    setPool(game, 6, { mind: 5, fury: 5 });
    game.edit((draft) => {
      draft.runePools.p1.universal = 5;
    });
    const trace = play(game, { pay: 2 });
    expect(trace.banishedChoices).toHaveLength(0);
    expect(trace.destinations).toHaveLength(0);
    expect(game.state.chain.items).toHaveLength(0);
    expect(game.state.cards).toBeDefined();
  });

  it("replays the banished unit to its base when asked", () => {
    const { game } = stage({ battlefield: [pawn.id] });
    const trace = play(game, { pay: 1, destinations: ["Base"] });
    expect(trace.destinations).toEqual(["Base"]);
    const placed = namedIn(game, "p1", "base", pawn.id);
    expect(placed).toHaveLength(1);
    expect(game.state.cards[placed[0]!]!.exhausted).toBe(true);
    expect(namedInOnField(game, pawn.id)).toHaveLength(0);
  });

  it("replays the banished unit to the same battlefield when asked", () => {
    const { game } = stage({ battlefield: [pawn.id] });
    play(game, { pay: 1, destinations: ["Same location"] });
    expect(namedInOnField(game, pawn.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", pawn.id)).toHaveLength(0);
    expect(exhaustedIn(game, "battlefield", pawn.id)).toBe(true);
  });

  it("banishing a token ends the effect without error (the token ceases to exist, 186.1)", () => {
    const { game } = stage({ battlefield: [pawn.id] });
    const [unit] = namedInOnField(game, pawn.id);
    game.edit((draft) => {
      draft.cards[unit!]!.token = true;
    });
    expect(() => play(game, { pay: 1, destinations: ["Base"] })).not.toThrow();
    expect(game.state.cards[unit!]).toBeUndefined();
    expect(game.state.players.p1.banishment).toHaveLength(0);
    expect(namedInOnField(game, pawn.id)).toHaveLength(0);
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("paying 2 Power banishes both chosen units and replays each to Base exhausted", () => {
    const { game } = stage({ base: [pawn.id, archer.id] });
    const beforeP = namedIn(game, "p1", "base", pawn.id)[0]!;
    const beforeA = namedIn(game, "p1", "base", archer.id)[0]!;
    const trace = play(game, {
      pay: 2,
      pick: (options) => options,
      destinations: ["Base", "Base"],
    });
    expect(trace.banishedChoices).toHaveLength(0);
    expect(trace.destinations).toEqual(["Base", "Base"]);
    expect(trace.orderChoices).toHaveLength(1);
    const afterP = namedIn(game, "p1", "base", pawn.id)[0]!;
    const afterA = namedIn(game, "p1", "base", archer.id)[0]!;
    expect(afterP).toBeDefined();
    expect(afterA).toBeDefined();
    expect(new Set([afterP, afterA]).size).toBe(2);
    expect(afterP).not.toBe(beforeP);
    expect(afterA).not.toBe(beforeA);
    expect(game.state.cards[afterP]!.exhausted).toBe(true);
    expect(game.state.cards[afterA]!.exhausted).toBe(true);
    expect(game.state.players.p1.banishment).toHaveLength(0);
  });

  it("paying 2 Power with 3 units asks for exactly 2 distinct units", () => {
    const { game } = stage({ base: [pawn.id, archer.id, scout.id] });
    const trace = play(game, {
      pay: 2,
      pick: (options) =>
        options.filter((id) => {
          const defId = game.state.cards[id]!.defId;
          return defId === pawn.id || defId === archer.id;
        }),
      destinations: ["Base", "Base"],
    });
    expect(trace.banishedChoices).toHaveLength(1);
    expect(trace.banishedChoices[0]).toMatchObject({ min: 2, max: 2 });
    expect(trace.banishedChoices[0]!.options).toHaveLength(3);
    expect(new Set(trace.banishedChoices[0]!.answer).size).toBe(2);
    expect(exhaustedIn(game, "base", pawn.id)).toBe(true);
    expect(exhaustedIn(game, "base", archer.id)).toBe(true);
    expect(namedIn(game, "p1", "base", scout.id)).toHaveLength(1);
    expect(game.state.cards[namedIn(game, "p1", "base", scout.id)[0]!]!.exhausted).toBe(false);
  });

  it("pays more Power than units controlled by banishing and replaying all of them", () => {
    const { game } = stage({ base: [pawn.id, archer.id] });
    const trace = play(game, { pay: 4, destinations: ["Base", "Base"] });
    // The banish asks for 4 but only 2 units exist: all are taken without a choice.
    expect(trace.banishedChoices).toHaveLength(0);
    expect(trace.destinations).toEqual(["Base", "Base"]);
    expect(trace.orderChoices).toHaveLength(1);
    expect(exhaustedIn(game, "base", pawn.id)).toBe(true);
    expect(exhaustedIn(game, "base", archer.id)).toBe(true);
    expect(unitIds(game, pawn.id)).toHaveLength(1);
    expect(unitIds(game, archer.id)).toHaveLength(1);
  });

  it("respects the chosen replay order and each unit's own original location", () => {
    const { game } = stage({ base: [archer.id], battlefield: [pawn.id] });
    const beforeP = namedInOnField(game, pawn.id)[0]!;
    const beforeA = namedIn(game, "p1", "base", archer.id)[0]!;
    const trace = play(game, {
      pay: 2,
      pick: (options) => options,
      order: (options) => options.find((id) => game.state.cards[id]!.defId === pawn.id)!,
      destinations: ["Same location", "Base"],
    });
    expect(trace.destinations).toEqual(["Same location", "Base"]);
    expect(trace.orderChoices).toHaveLength(1);
    expect(exhaustedIn(game, "battlefield", pawn.id)).toBe(true);
    expect(namedInOnField(game, pawn.id)).toHaveLength(1);
    expect(exhaustedIn(game, "base", archer.id)).toBe(true);
    expect(namedIn(game, "p1", "base", archer.id)).toHaveLength(1);
    expect(namedInOnField(game, pawn.id)[0]).not.toBe(beforeP);
    expect(namedIn(game, "p1", "base", archer.id)[0]).not.toBe(beforeA);
  });

  it("banishes a token and still replays the other chosen unit", () => {
    const { game } = stage({ base: [pawn.id, archer.id] });
    const tokenId = namedIn(game, "p1", "base", archer.id)[0]!;
    game.edit((draft) => {
      draft.cards[tokenId]!.token = true;
    });
    expect(() =>
      play(game, { pay: 2, pick: (options) => options, destinations: ["Base"] }),
    ).not.toThrow();
    expect(game.state.cards[tokenId]).toBeUndefined();
    expect(game.state.players.p1.banishment).toHaveLength(0);
    expect(exhaustedIn(game, "base", pawn.id)).toBe(true);
  });

  it("is deterministic and conserves the cards", () => {
    const first = stage({ base: [pawn.id, archer.id] });
    const second = stage({ base: [pawn.id, archer.id] });
    const run = (game: Game) =>
      play(game, {
        pay: 2,
        pick: (options) => [...options].reverse(),
        destinations: ["Same location", "Base"],
      });
    run(first.game);
    run(second.game);
    expect(hashState(first.game.state)).toBe(hashState(second.game.state));
    expect(() => assertConservation(first.game.state)).not.toThrow();
  });
});
