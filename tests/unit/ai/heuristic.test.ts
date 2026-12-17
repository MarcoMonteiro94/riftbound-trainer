import { expect, it } from "vitest";
import { botInput, botRng, heuristicBot, playMatch, randomBot } from "@/lib/sim/ai";
import { findCatalogCard, toCardDefinition } from "@/lib/sim/cards";
import {
  createGame,
  applyIntent,
  hashState,
  replay,
  type GameState,
  type IntentInput,
} from "@/lib/sim/engine";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import { buildState } from "../engine/fixtures/build-state";

it("makes the same non-concession choice from the same match and bot seeds", () => {
  const choose = (): IntentInput => {
    const state = createGame(duelConfigF2(1), DECK_DEFS);
    const seat = state.turn.firstPlayer;
    const input = botInput(state, seat, DECK_DEFS, { rng: botRng(12, seat, state.seq) });
    const intent = heuristicBot.choose(input);
    expect(input.legal).toContain(intent);
    expect(intent.type).toBe("mulligan");
    return intent;
  };
  expect(choose()).toEqual(choose());
});

it("plays the same whole match twice from the same match and bot seeds", () => {
  const play = () =>
    playMatch(
      duelConfigF2(3),
      DECK_DEFS,
      { p1: heuristicBot, p2: heuristicBot },
      { maxSteps: 2_000, botSeed: 5 },
    );
  const first = play();
  expect(first.finished).toBe(true);
  expect(play().log).toEqual(first.log);
}, 60_000);

it("wins at least 80 of 100 synthetic matches without conceding or reaching maxSteps", () => {
  const maxSteps = 2_000;
  let wins = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const seat = seed % 2 === 1 ? "p1" : "p2";
    const bots =
      seat === "p1" ? { p1: heuristicBot, p2: randomBot } : { p1: randomBot, p2: heuristicBot };
    const config = duelConfigF2(seed);
    const result = playMatch(config, DECK_DEFS, bots, { maxSteps, botSeed: 12 });
    expect(result.finished, `seed ${seed}`).toBe(true);
    expect(result.steps, `seed ${seed}`).toBeLessThan(maxSteps);
    expect(result.log.some((intent) => intent.type === "concede")).toBe(false);
    if (result.winner === seat) wins++;
    if (seed === 1) {
      expect(hashState(replay(config, result.log, DECK_DEFS).state)).toBe(hashState(result.state));
    }
  }
  expect(wins).toBeGreaterThanOrEqual(80);
}, 300_000);

it("chooses in under 50 ms on average in Main with a full hand", () => {
  const state = buildState({
    p1: {
      base: ["a-unit-1", "a-unit-2", "a-unit-3"],
      hand: [...duelConfigF2(1).players.p1.mainDeck.slice(0, 10)],
      runes: ["a-rune-fury", "a-rune-calm", "a-rune-fury", "a-rune-calm"],
    },
  });
  const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(1, "p1", 0) });
  expect(input.legal.length).toBeGreaterThan(20);
  const samples = 100;
  heuristicBot.choose(input);
  const start = performance.now();
  for (let i = 0; i < samples; i++) heuristicBot.choose(input);
  expect((performance.now() - start) / samples).toBeLessThan(50);
});

it("accepts a free optional draw with cards left in the Main Deck", () => {
  const { config, defs, intents } = SCENARIOS["decision-yes-no"];
  const state = replay(config, intents, defs).state;
  const input = botInput(state, "p1", defs, { rng: botRng(1, "p1", state.seq) });
  const choice = heuristicBot.choose(input);
  expect(choice).toMatchObject({ type: "decide", answer: true });
  expect(applyIntent(state, choice, defs).state.players.p1.hand.length).toBe(
    state.players.p1.hand.length + 1,
  );
});

it("targets the enemy unit with the greater Might", () => {
  const defs = {
    ...DECK_DEFS,
    targetingSpell: {
      ...DECK_DEFS["a-spell"]!,
      id: "targetingSpell",
      energyCost: 0,
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy" },
            count: { exact: 1 },
            bind: "target",
          },
          { kind: "exhaust", target: { bound: "target" } },
        ],
      } as const,
    },
  };
  const initial = buildState({
    p1: { hand: ["targetingSpell"] },
    p2: { base: ["b-unit-1", "b-unit-5"] },
  });
  const state = applyIntent(
    initial,
    { type: "playCard", seat: "p1", cardId: initial.players.p1.hand[0]! },
    defs,
  ).state;
  const input = botInput(state, "p1", defs, { rng: botRng(1, "p1", state.seq) });
  expect(heuristicBot.choose(input)).toMatchObject({
    type: "decide",
    answer: [initial.players.p2.base[1]],
  });
});

it("declines an optional discard", () => {
  const { config, defs, intents } = SCENARIOS["decision-yes-no"];
  const changedDefs = {
    ...defs,
    "a-may-draw": {
      ...defs["a-may-draw"]!,
      effect: { kind: "may", step: { kind: "discard", amount: 1 } } as const,
    },
  };
  const state = replay(config, intents, changedDefs).state;
  const input = botInput(state, "p1", changedDefs, { rng: botRng(1, "p1", state.seq) });
  expect(heuristicBot.choose(input)).toMatchObject({ type: "decide", answer: false });
});

it("makes the same public choice when the opponent's hidden cards change", () => {
  const p1 = { base: ["a-unit-1"], hand: ["a-unit-2"], runes: ["a-rune-fury", "a-rune-calm"] };
  const first = buildState({ p1, p2: { hand: ["b-unit-1"], mainDeck: ["b-reaction"] } });
  const second = buildState({ p1, p2: { hand: ["b-reaction"], mainDeck: ["b-unit-5"] } });
  const input = (state: typeof first) =>
    botInput(state, "p1", DECK_DEFS, { rng: botRng(1, "p1", state.seq) });
  expect(input(first)).toEqual(input(second));
  expect(heuristicBot.choose(input(second))).toEqual(heuristicBot.choose(input(first)));
});

it("passes with spare Energy rather than weakening a held Battlefield without a gain", () => {
  const initial = buildState({
    p1: { base: ["a-unit-1", "a-unit-2"], runes: Array<string>(5).fill("a-rune-fury") },
    p2: { base: ["b-unit-5"] },
  });
  const state = {
    ...initial,
    players: {
      p1: { ...initial.players.p1, base: initial.players.p1.base.slice(2) },
      p2: { ...initial.players.p2, base: [] },
    },
    battlefields: [
      { ...initial.battlefields[0]!, units: initial.players.p1.base.slice(0, 2), controller: "p1" },
      { ...initial.battlefields[1]!, units: initial.players.p2.base, controller: "p2" },
    ] as const,
  };
  const input = botInput(state, "p1", DECK_DEFS, { rng: botRng(1, "p1", state.seq) });
  expect(input.legal.some((intent) => intent.type === "standardMove")).toBe(true);
  expect(heuristicBot.choose(input)).toMatchObject({ type: "endTurn" });
});

// #605: o bot esconde cartas [Hidden] e as joga da Facedown Zone nos turnos seguintes.
const HIDDEN_DEFS = {
  ...DECK_DEFS,
  "hid-unit": {
    ...DECK_DEFS["a-unit-2"]!,
    id: "hid-unit",
    name: "hid-unit",
    energyCost: 9,
    powerCost: [],
    keywords: [{ id: "hidden" as const }],
  },
  "hid-dud": {
    ...DECK_DEFS["a-spell"]!,
    id: "hid-dud",
    name: "hid-dud",
    energyCost: 9,
    keywords: [{ id: "hidden" as const }],
  },
};

function holdingState(hand: string[]) {
  const initial = buildState({
    p1: { base: ["a-unit-1"], hand, runes: Array<string>(4).fill("a-rune-fury") },
  });
  const unit = initial.players.p1.base[0]!;
  return {
    ...initial,
    players: {
      ...initial.players,
      p1: { ...initial.players.p1, base: initial.players.p1.base.slice(1) },
    },
    battlefields: [
      { ...initial.battlefields[0]!, units: [unit], controller: "p1" },
      initial.battlefields[1]!,
    ] as const,
  };
}

it("hides a Hidden unit it cannot afford, then plays it from the Facedown Zone later", () => {
  const state = holdingState(["hid-unit"]);
  const card = state.players.p1.hand[0]!;
  const choose = (s: GameState, seat: "p1" | "p2" = "p1") =>
    heuristicBot.choose(botInput(s, seat, HIDDEN_DEFS, { rng: botRng(1, seat, s.seq) }));
  const first = choose(state);
  expect(first).toMatchObject({
    type: "hide",
    cardId: card,
    battlefieldId: state.battlefields[0].card,
  });
  let next = applyIntent(state, first, HIDDEN_DEFS).state;
  expect(next.battlefields[0]!.facedown).not.toBeNull();
  next = applyIntent(next, { type: "endTurn", seat: "p1" }, HIDDEN_DEFS).state;
  next = applyIntent(next, { type: "endTurn", seat: "p2" }, HIDDEN_DEFS).state;
  const later = choose(next);
  expect(later).toMatchObject({
    type: "playCard",
    seat: "p1",
    cardId: next.battlefields[0]!.facedown,
  });
  expect(applyIntent(next, later, HIDDEN_DEFS).state.battlefields[0]!.facedown).toBeNull();
});

it("does not hide a card that would do nothing once played", () => {
  const state = holdingState(["hid-dud"]);
  const input = botInput(state, "p1", HIDDEN_DEFS, { rng: botRng(1, "p1", state.seq) });
  expect(input.legal.some((intent) => intent.type === "hide")).toBe(true);
  expect(heuristicBot.choose(input).type).not.toBe("hide");
});

it("equips a detached Guardian Angel to a friendly unit", () => {
  const angel = toCardDefinition(findCatalogCard("Guardian Angel")!);
  const defs = { ...DECK_DEFS, [angel.id]: angel };
  const initial = buildState({
    p1: {
      base: [angel.id, "a-unit-2", "a-unit-5"],
      runes: ["a-rune-calm"],
    },
  });
  // Exhaust the units so only Equip and ending the turn compete.
  const state = {
    ...initial,
    cards: Object.fromEntries(
      Object.entries(initial.cards).map(([id, card]) => [
        id,
        initial.players.p1.base.includes(card.id as never) ? { ...card, exhausted: true } : card,
      ]),
    ),
  };
  const input = botInput(state, "p1", defs, { rng: botRng(1, "p1", state.seq) });
  const choice = heuristicBot.choose(input);
  expect(choice).toMatchObject({ type: "activateAbility", abilityId: "kw:equip:0" });
  const after = applyIntent(state, choice, defs).state;
  expect(after.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
  const answer = heuristicBot.choose(
    botInput(after, "p1", defs, { rng: botRng(1, "p1", after.seq) }),
  );
  expect(answer).toMatchObject({ type: "decide" });
  const chosen = (answer as { answer: readonly string[] }).answer;
  expect(chosen).toHaveLength(1);
  const target = after.cards[chosen[0] as never];
  expect(target?.controller).toBe("p1");
  expect(after.players.p1.base).toContain(chosen[0]);
  expect(defs[target!.defId]?.type).toBe("unit");
});
