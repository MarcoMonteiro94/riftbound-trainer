import { describe, expect, it } from "vitest";
import {
  applyIntent,
  canonicalPayment,
  cardInstanceId,
  createGame,
  DEFAULT_RULES,
  DOMAINS,
  legalIntents,
  prospectiveCost,
  SEATS,
  type CardDefinitionMap,
  type Cost,
  type Domain,
  type GameState,
  type IntentInput,
  type PowerSymbol,
  type RunePool,
} from "@/lib/sim/engine";
import { autoPay } from "@/lib/sim/client";
import { DECK_DEFS, duelConfig } from "@/lib/sim/client/fixtures/decks";
import { buildState } from "../engine/fixtures/build-state";

const DEFS = DECK_DEFS;

function withPool(state: GameState, pool: Partial<RunePool>): GameState {
  return {
    ...state,
    runePools: { ...state.runePools, p1: { ...state.runePools.p1, ...pool } },
  };
}

const noPower = (): Record<Domain, number> =>
  Object.fromEntries(DOMAINS.map((d) => [d, 0])) as Record<Domain, number>;

describe("autoPay", () => {
  it("returns an empty payment when the pool covers the cost", () => {
    const state = withPool(buildState({ p1: { runes: ["a-rune-fury"] } }), {
      energy: 2,
      power: { ...noPower(), fury: 1 },
    });
    expect(autoPay(state, "p1", { energy: 2, power: ["fury"] }, DEFS)).toEqual([]);
  });

  it("uses Energy left in the pool before exhausting a rune", () => {
    const state = withPool(buildState({ p1: { runes: ["a-rune-fury", "a-rune-calm"] } }), {
      energy: 1,
    });
    const [fury] = state.players.p1.base;
    expect(autoPay(state, "p1", { energy: 1, power: [] }, DEFS)).toEqual([]);
    expect(autoPay(state, "p1", { energy: 2, power: [] }, DEFS)).toEqual([
      { runeId: fury, ability: "exhaust" },
    ]);
  });

  it("uses Power and universal Power in the pool before recycling a rune", () => {
    const state = withPool(buildState({ p1: { runes: ["a-rune-fury", "a-rune-calm"] } }), {
      universal: 1,
    });
    expect(autoPay(state, "p1", { energy: 0, power: ["calm"] }, DEFS)).toEqual([]);
  });

  it("does not recycle when exhausting is enough", () => {
    const state = withPool(buildState({ p1: { runes: ["a-rune-fury", "a-rune-fury"] } }), {
      power: { ...noPower(), fury: 1 },
    });
    const [fury1] = state.players.p1.base;
    expect(autoPay(state, "p1", { energy: 1, power: ["fury"] }, DEFS)).toEqual([
      { runeId: fury1, ability: "exhaust" },
    ]);
  });

  it("keeps the domain the hand needs over keeping a ready rune", () => {
    // Recycling the exhausted Calm rune would cost no Energy, but leave the Calm card unpayable.
    const state = buildState({
      p1: { hand: ["a-unit-5"], runes: ["a-rune-fury"], exhaustedRunes: ["a-rune-calm"] },
    });
    const [fury, calm] = state.players.p1.base;
    const cost: Cost = { energy: 0, power: ["A"] };
    expect(autoPay(state, "p1", cost, DEFS)).toEqual([{ runeId: calm, ability: "recycle" }]);
    expect(autoPay(state, "p1", cost, DEFS, { keepFor: state.players.p1.hand })).toEqual([
      { runeId: fury, ability: "recycle" },
    ]);
  });

  it("exhausts then recycles the same rune for Energy and Power", () => {
    const state = buildState({ p1: { runes: ["a-rune-calm", "a-rune-fury"] } });
    const [, fury] = state.players.p1.base;
    expect(autoPay(state, "p1", { energy: 1, power: ["fury"] }, DEFS)).toEqual([
      { runeId: fury, ability: "exhaust" },
      { runeId: fury, ability: "recycle" },
    ]);
  });

  it("recycles an already exhausted rune before a ready one", () => {
    const state = buildState({
      p1: { runes: ["a-rune-fury"], exhaustedRunes: ["a-rune-fury"] },
    });
    const [, exhausted] = state.players.p1.base;
    expect(autoPay(state, "p1", { energy: 0, power: ["fury"] }, DEFS)).toEqual([
      { runeId: exhausted, ability: "recycle" },
    ]);
  });

  it("with 2 Fury and 1 Calm ready, a 1-Energy cost and a Calm card in hand, exhausts a Fury", () => {
    // The Calm rune has the lowest id, so only `keepFor` steers away from it.
    const state = buildState({
      p1: { hand: ["a-unit-5"], runes: ["a-rune-calm", "a-rune-fury", "a-rune-fury"] },
    });
    const [calm, fury1] = state.players.p1.base;
    const keepFor = [...state.players.p1.hand];
    expect(autoPay(state, "p1", { energy: 1, power: [] }, DEFS)).toEqual([
      { runeId: calm, ability: "exhaust" },
    ]);
    expect(autoPay(state, "p1", { energy: 1, power: [] }, DEFS, { keepFor })).toEqual([
      { runeId: fury1, ability: "exhaust" },
    ]);
  });

  it("pays [A] with a rune of a domain the hand does not need", () => {
    const state = buildState({
      p1: { hand: ["a-unit-5"], runes: ["a-rune-calm", "a-rune-fury"] },
    });
    const [, fury] = state.players.p1.base;
    const keepFor = [...state.players.p1.hand];
    expect(autoPay(state, "p1", { energy: 0, power: ["A"] }, DEFS, { keepFor })).toEqual([
      { runeId: fury, ability: "recycle" },
    ]);
  });

  it("reads [C] with the card's domains", () => {
    const state = buildState({ p1: { runes: ["a-rune-calm", "a-rune-fury"] } });
    const [calm, fury] = state.players.p1.base;
    expect(
      autoPay(state, "p1", { energy: 0, power: ["C"] }, DEFS, { cardDomains: ["fury"] }),
    ).toEqual([{ runeId: fury, ability: "recycle" }]);
    expect(
      autoPay(state, "p1", { energy: 0, power: ["C"] }, DEFS, { cardDomains: ["calm"] }),
    ).toEqual([{ runeId: calm, ability: "recycle" }]);
  });

  it("returns null when no payment exists", () => {
    const state = buildState({ p1: { runes: ["a-rune-fury"], exhaustedRunes: ["a-rune-calm"] } });
    expect(autoPay(state, "p1", { energy: 2, power: [] }, DEFS)).toBeNull();
    expect(autoPay(state, "p1", { energy: 0, power: ["mind"] }, DEFS)).toBeNull();
    expect(autoPay(state, "p1", { energy: 0, power: ["fury", "fury"] }, DEFS)).toBeNull();
  });

  it("is deterministic: the same input gives the same payment", () => {
    const state = buildState({
      p1: {
        hand: ["a-unit-5", "a-unit-3"],
        runes: ["a-rune-fury", "a-rune-calm", "a-rune-fury", "a-rune-calm"],
        exhaustedRunes: ["a-rune-calm"],
      },
    });
    const keepFor = [...state.players.p1.hand];
    const cost: Cost = { energy: 2, power: ["A", "calm"] };
    const first = autoPay(state, "p1", cost, DEFS, { keepFor });
    expect(first).not.toBeNull();
    for (let i = 0; i < 5; i++) {
      expect(autoPay(structuredClone(state), "p1", cost, DEFS, { keepFor })).toEqual(first);
    }
    // Neither the order of the Base nor of `keepFor` changes the payment.
    const base = [...state.players.p1.base].reverse();
    const shuffled: GameState = {
      ...state,
      players: { ...state.players, p1: { ...state.players.p1, base } },
    };
    expect(autoPay(shuffled, "p1", cost, DEFS, { keepFor: [...keepFor].reverse() })).toEqual(first);
  });
});

/* ---------------------------------------------------------------- */
/*  Properties                                                      */
/* ---------------------------------------------------------------- */

/** Every state of a 10-turn bot game, as in the smoke test. */
function smokeStates(seed: number): GameState[] {
  let state = createGame(duelConfig(seed), DEFS);
  const states: GameState[] = [];
  for (let step = 0; state.turn.number <= 10 && step < 2000; step++) {
    states.push(state);
    let pick: IntentInput | undefined;
    for (const seat of SEATS) {
      const intents = legalIntents(state, seat, DEFS).filter((i) => i.type !== "concede");
      pick ??= intents.find((i) => i.type === "playCard") ?? intents[0];
    }
    if (!pick) break;
    state = applyIntent(state, pick, DEFS).state;
  }
  return states;
}

describe("autoPay properties", () => {
  // Replays two ten-turn games and checks each playable intent under CI contention.
  it(
    "every payment is accepted by applyIntent in a playCard (smoke states)",
    { timeout: 20_000 },
    () => {
      let checked = 0;
      for (const seed of [11, 23]) {
        for (const state of smokeStates(seed)) {
          for (const seat of SEATS) {
            for (const intent of legalIntents(state, seat, DEFS)) {
              if (intent.type !== "playCard") continue;
              const cardId = cardInstanceId(intent.cardId);
              const def = DEFS[state.cards[cardId]!.defId]!;
              const cost = prospectiveCost(state, seat, cardId, def, DEFS, DEFAULT_RULES)!;
              const keepFor = state.players[seat].hand.filter((id) => id !== cardId);
              const payWith = autoPay(state, seat, cost, DEFS, {
                cardDomains: def.domains,
                keepFor,
              });
              expect(payWith, JSON.stringify(intent)).not.toBeNull();
              const played = { ...intent, payWith: payWith! };
              expect(() => applyIntent(state, played, DEFS), JSON.stringify(played)).not.toThrow();
              checked++;
            }
          }
        }
      }
      expect(checked).toBeGreaterThan(20);
    },
  );

  it("finds a payment whenever canonicalPayment does, and it pays (random states)", () => {
    // A small LCG: the test's own seeded randomness.
    let seed = 12345;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) >>> 0;
      return (seed >>> 8) % n;
    };
    const runeDefs = ["a-rune-fury", "a-rune-calm", "b-rune-mind"];
    const defs: CardDefinitionMap = { ...DEFS, "b-rune-mind": DEFS["b-rune-mind"]! };
    const symbols: PowerSymbol[] = ["fury", "calm", "mind", "C", "A"];
    const domainSets: Domain[][] = [[], ["fury"], ["calm"], ["fury", "calm"], ["mind", "calm"]];
    let found = 0;
    for (let trial = 0; trial < 600; trial++) {
      const pick = (count: number) => Array.from({ length: count }, () => runeDefs[rand(3)]!);
      let state = buildState({
        p1: { hand: ["a-unit-5", "a-unit-3"], runes: pick(rand(8)), exhaustedRunes: pick(rand(4)) },
      });
      state = withPool(state, {
        energy: rand(2),
        power: { ...noPower(), fury: rand(2) === 0 ? 1 : 0, calm: rand(3) === 0 ? 1 : 0 },
        universal: rand(4) === 0 ? 1 : 0,
      });
      const cost: Cost = {
        energy: rand(7),
        power: Array.from({ length: rand(5) }, () => symbols[rand(symbols.length)]!),
      };
      const cardDomains = domainSets[rand(domainSets.length)]!;
      const canonical = canonicalPayment(state, "p1", cost, defs, cardDomains);
      const payment = autoPay(state, "p1", cost, defs, {
        cardDomains,
        keepFor: state.players.p1.hand,
      });
      const context = JSON.stringify({ cost, cardDomains, pool: state.runePools.p1 });
      if (canonical !== null) expect(payment, context).not.toBeNull();
      if (payment === null) continue;
      found++;
      // Play a card of that cost and domain with the payment.
      const card = { ...defs["a-spell"]!, id: "x-card", domains: cardDomains };
      const xdefs: CardDefinitionMap = {
        ...defs,
        "x-card": { ...card, energyCost: cost.energy, powerCost: cost.power },
      };
      const handCard = state.players.p1.hand[0]!;
      const played: GameState = {
        ...state,
        cards: { ...state.cards, [handCard]: { ...state.cards[handCard]!, defId: "x-card" } },
      };
      const intent: IntentInput = {
        type: "playCard",
        seat: "p1",
        cardId: handCard,
        payWith: payment,
      };
      expect(() => applyIntent(played, intent, xdefs), context).not.toThrow();
    }
    expect(found).toBeGreaterThan(100);
  });
});
