import { describe, expect, it } from "vitest";
import {
  applyIntent,
  canonicalPayment,
  checkIntent,
  createGame,
  decisionId,
  DEFAULT_RULES,
  engineRules,
  legalIntents,
  validUnitPlayLocations,
  type CardDefinitionMap,
  type EngineRules,
  type PlayLocation,
  type RuneActivation,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { buildState } from "./fixtures/build-state";
import { DECK_DEFS, duelConfig } from "@/lib/sim/client/fixtures/decks";

const DEFS = DECK_DEFS;

const types = (intents: readonly IntentInput[]) => [...new Set(intents.map((i) => i.type))];

function expectAllAccepted(
  state: GameState,
  seat: Seat,
  rules: EngineRules = DEFAULT_RULES,
): IntentInput[] {
  const intents = legalIntents(state, seat, DEFS, rules);
  for (const intent of intents) {
    expect(() => applyIntent(state, intent, DEFS, rules), JSON.stringify(intent)).not.toThrow();
  }
  return intents;
}

describe("legalIntents in setup", () => {
  it("offers both seats every subset of 0 to 2 hand cards, and concede (#1030)", () => {
    const state = createGame(duelConfig(1), DEFS);
    expect(state.turn.mulliganPending).toEqual({ p1: true, p2: true });
    for (const seat of ["p1", "p2"] as const) {
      const intents = expectAllAccepted(state, seat);
      const mulligans = intents.filter((i) => i.type === "mulligan");
      // 4 cards in hand: 1 + 4 + 6 subsets.
      expect(mulligans).toHaveLength(11);
      expect(mulligans[0]).toEqual({ type: "mulligan", seat, cardIds: [] });
      expect(types(intents)).toEqual(["mulligan", "concede"]);
    }
  });

  it("offers the seat that already chose only concede while the other is still pending", () => {
    const state = createGame(duelConfig(1), DEFS);
    const next = applyIntent(state, { type: "mulligan", seat: "p1", cardIds: [] }, DEFS).state;
    expect(next.turn.phase).toBe("mulligan");
    expect(next.turn.mulliganPending).toEqual({ p1: false, p2: true });
    expect(expectAllAccepted(next, "p1")).toEqual([{ type: "concede", seat: "p1" }]);
    expect(types(expectAllAccepted(next, "p2"))).toEqual(["mulligan", "concede"]);
  });

  it("offers startGame to the First Player once both mulligans are done", () => {
    let state = createGame(duelConfig(1), DEFS);
    state = applyIntent(state, { type: "mulligan", seat: "p1", cardIds: [] }, DEFS).state;
    state = applyIntent(state, { type: "mulligan", seat: "p2", cardIds: [] }, DEFS).state;
    const first = state.turn.firstPlayer;
    expect(expectAllAccepted(state, first)).toEqual([
      { type: "startGame", seat: first },
      { type: "concede", seat: first },
    ]);
  });

  it("is empty once the game is over", () => {
    const state = applyIntent(buildState(), { type: "concede", seat: "p1" }, DEFS).state;
    expect(legalIntents(state, "p1", DEFS)).toEqual([]);
    expect(legalIntents(state, "p2", DEFS)).toEqual([]);
  });
});

describe("legalIntents with a pending decision (333–335, 412)", () => {
  const rules = engineRules({ battlefieldChoices: { legalIntentsTest: () => {} } });
  const base = buildState();
  const [bf1, bf2] = base.battlefields.map((bf) => bf.card);
  const state: GameState = {
    ...base,
    chain: { ...base.chain, priority: null },
    pendingDecision: {
      id: decisionId("dc99"),
      seat: "p1",
      kind: "chooseBattlefield",
      options: [bf1!, bf2!],
      params: {},
      resume: { purpose: "legalIntentsTest" },
    },
  };

  it("offers the deciding seat one decide per option, and concede", () => {
    expect(expectAllAccepted(state, "p1", rules)).toEqual([
      { type: "decide", seat: "p1", decisionId: "dc99", answer: bf1 },
      { type: "decide", seat: "p1", decisionId: "dc99", answer: bf2 },
      { type: "concede", seat: "p1" },
    ]);
  });

  it("offers the other seat only concede", () => {
    expect(expectAllAccepted(state, "p2", rules)).toEqual([{ type: "concede", seat: "p2" }]);
  });
});

describe("legalIntents in the Main Phase with Priority (312.1, 316.9)", () => {
  const state = buildState({
    p1: {
      hand: ["a-unit-1", "a-unit-3", "a-gear", "a-spell", "a-reaction", "a-unit-5"],
      runes: ["a-rune-fury", "a-rune-calm", "a-rune-fury"],
      champion: "a-champion",
    },
    p2: {
      hand: ["b-reaction", "b-unit-1"],
      runes: ["b-rune-mind", "b-rune-body"],
    },
  });

  it("gives the Turn Player endTurn, the playable cards, rune abilities and concede", () => {
    const intents = expectAllAccepted(state, "p1");
    expect(intents.some((i) => i.type === "endTurn")).toBe(true);
    expect(intents.some((i) => i.type === "passPriority")).toBe(false);
    expect(intents.at(-1)).toEqual({ type: "concede", seat: "p1" });
    const played = intents.flatMap((i) => (i.type === "playCard" ? [i.cardId] : []));
    const defOf = (id: string) => state.cards[id as keyof typeof state.cards]!.defId;
    // a-unit-5 costs 4 + [calm] and there are 3 runes: not affordable.
    expect(new Set(played.map(defOf))).toEqual(
      new Set(["a-unit-1", "a-unit-3", "a-gear", "a-spell", "a-reaction", "a-champion"]),
    );
  });

  it("gives the opponent only concede (no Priority, so no Reaction either)", () => {
    expect(expectAllAccepted(state, "p2")).toEqual([{ type: "concede", seat: "p2" }]);
  });

  it("offers one unit play per valid Location (355.2.a)", () => {
    const controlled = {
      ...state,
      battlefields: state.battlefields.map((bf) => ({ ...bf, controller: "p1" as const })),
    };
    const unitPlays = expectAllAccepted(controlled, "p1").filter(
      (i) => i.type === "playCard" && controlled.cards[i.cardId as never]!.defId === "a-unit-1",
    );
    expect(unitPlays.map((i) => (i.type === "playCard" ? i.location : null))).toEqual([
      { kind: "base", seat: "p1" },
      { kind: "battlefield", id: controlled.battlefields[0]!.card },
      { kind: "battlefield", id: controlled.battlefields[1]!.card },
    ]);
  });
});

describe("legalIntents with a spell on the chain (309.1.a, 159.2)", () => {
  function withSpell(): GameState {
    const state = buildState({
      p1: {
        hand: ["a-spell", "a-reaction", "a-unit-1"],
        runes: ["a-rune-fury", "a-rune-calm", "a-rune-fury"],
      },
      p2: {
        hand: ["b-reaction", "b-action", "b-unit-1"],
        runes: ["b-rune-mind", "b-rune-body"],
      },
    });
    const spell = state.players.p1.hand[0]!;
    const play = legalIntents(state, "p1", DEFS).find(
      (i) => i.type === "playCard" && i.cardId === spell,
    )!;
    return applyIntent(state, play, DEFS).state;
  }

  it.each(["p1", "p2"] as const)(
    "gives the Priority holder (%s) passPriority, Reactions and concede, never endTurn",
    (holder) => {
      let state = withSpell();
      expect(state.chain.items).toHaveLength(1);
      if (holder === "p2")
        state = applyIntent(state, { type: "passPriority", seat: "p1" }, DEFS).state;
      expect(state.chain.priority).toBe(holder);

      const intents = expectAllAccepted(state, holder);
      expect(intents[0]).toEqual({ type: "passPriority", seat: holder });
      expect(intents.at(-1)).toEqual({ type: "concede", seat: holder });
      expect(intents.some((i) => i.type === "endTurn")).toBe(false);
      for (const intent of intents) {
        expect(["passPriority", "playCard", "activateRune", "concede"]).toContain(intent.type);
        if (intent.type === "playCard") {
          const defId = state.cards[intent.cardId as never]!.defId;
          expect(DEFS[defId]!.timing).toBe("reaction");
        }
      }
      expect(intents.some((i) => i.type === "playCard")).toBe(true);

      const other = holder === "p1" ? "p2" : "p1";
      expect(expectAllAccepted(state, other)).toEqual([{ type: "concede", seat: other }]);
    },
  );
});

describe("canonicalPayment", () => {
  it("exhausts ready runes for Energy (domains needed for Power first, then id order)", () => {
    const state = buildState({
      p1: { runes: ["a-rune-calm", "a-rune-fury", "a-rune-fury", "a-rune-calm"] },
    });
    const [calm1, fury1, fury2] = state.players.p1.base;
    // a-unit-3 costs 2 + [fury]: exhaust both fury runes, then recycle one of them.
    expect(canonicalPayment(state, "p1", { energy: 2, power: ["fury"] }, DEFS)).toEqual([
      { runeId: fury1, ability: "exhaust" },
      { runeId: fury2, ability: "exhaust" },
      { runeId: fury1, ability: "recycle" },
    ]);
    expect(canonicalPayment(state, "p1", { energy: 3, power: [] }, DEFS)).toEqual([
      { runeId: calm1, ability: "exhaust" },
      { runeId: fury1, ability: "exhaust" },
      { runeId: fury2, ability: "exhaust" },
    ]);
  });

  it("gets Energy and Power from one rune by exhausting and then recycling it", () => {
    const state = buildState({ p1: { runes: ["a-rune-calm", "a-rune-fury"] } });
    const [, fury] = state.players.p1.base;
    expect(canonicalPayment(state, "p1", { energy: 1, power: ["fury"] }, DEFS)).toEqual([
      { runeId: fury, ability: "exhaust" },
      { runeId: fury, ability: "recycle" },
    ]);
  });

  it("recycles exhausted runes first and uses what the pool already holds", () => {
    const state = buildState({
      p1: { runes: ["a-rune-fury", "a-rune-fury"], exhaustedRunes: ["a-rune-fury"] },
    });
    const [ready1, , exhausted] = state.players.p1.base;
    const pooled: GameState = {
      ...state,
      runePools: { ...state.runePools, p1: { ...state.runePools.p1, energy: 1 } },
    };
    expect(canonicalPayment(pooled, "p1", { energy: 1, power: ["fury"] }, DEFS)).toEqual([
      { runeId: exhausted, ability: "recycle" },
    ]);
    expect(canonicalPayment(pooled, "p1", { energy: 2, power: ["fury", "fury"] }, DEFS)).toEqual([
      { runeId: ready1, ability: "exhaust" },
      { runeId: ready1, ability: "recycle" },
      { runeId: exhausted, ability: "recycle" },
    ]);
  });

  it("returns an empty payment when the pool covers the cost", () => {
    const state = buildState({ p1: { runes: ["a-rune-fury"] } });
    expect(canonicalPayment(state, "p1", { energy: 0, power: [] }, DEFS)).toEqual([]);
  });

  it("returns null when the runes cannot cover the cost", () => {
    const state = buildState({ p1: { runes: ["a-rune-fury"] } });
    expect(canonicalPayment(state, "p1", { energy: 0, power: ["calm"] }, DEFS)).toBeNull();
    expect(canonicalPayment(state, "p1", { energy: 2, power: [] }, DEFS)).toBeNull();
  });

  it("spends universal Power where no rune of the domain could pay (163.2.b)", () => {
    const state = buildState({ p1: { runes: ["a-rune-fury", "a-rune-fury"] } });
    const [fury1] = state.players.p1.base;
    const pooled = withPool(state, { universal: 1 });
    // Calm can only come from universal; fury is recycled from a rune.
    expect(canonicalPayment(pooled, "p1", { energy: 0, power: ["fury", "calm"] }, DEFS)).toEqual([
      { runeId: fury1, ability: "recycle" },
    ]);
    // With nothing left to cover, universal saves a recycle.
    expect(canonicalPayment(pooled, "p1", { energy: 0, power: ["fury"] }, DEFS)).toEqual([]);
    expect(canonicalPayment(pooled, "p1", { energy: 0, power: ["calm", "calm"] }, DEFS)).toBeNull();
  });

  it("never recycles a rune of several domains for Power, but exhausts it for Energy", () => {
    const defs: CardDefinitionMap = {
      ...DEFS,
      "dual-rune": { ...DEFS["a-rune-fury"]!, id: "dual-rune", domains: ["fury", "calm"] },
    };
    const state = buildState({ p1: { runes: ["dual-rune"] } });
    const [dual] = state.players.p1.base;
    expect(canonicalPayment(state, "p1", { energy: 1, power: [] }, defs)).toEqual([
      { runeId: dual, ability: "exhaust" },
    ]);
    expect(canonicalPayment(state, "p1", { energy: 0, power: ["fury"] }, defs)).toBeNull();
    const intents = legalIntents(state, "p1", defs);
    expect(intents).toContainEqual({
      type: "activateRune",
      seat: "p1",
      runeId: dual,
      ability: "exhaust",
    });
    expect(intents.some((i) => i.type === "activateRune" && i.ability === "recycle")).toBe(false);
  });
});

function withPool(state: GameState, pool: Partial<GameState["runePools"]["p1"]>): GameState {
  const seat = state.chain.priority!;
  return {
    ...state,
    runePools: { ...state.runePools, [seat]: { ...state.runePools[seat], ...pool } },
  };
}

/**
 * Completeness: brute force every payment (each rune unused, exhausted,
 * recycled, or exhausted then recycled) of every card at every Location, and
 * check that `legalIntents` offers a play of exactly the (card, Location)
 * pairs some payment makes legal.
 */
describe("legalIntents completeness for playCard", () => {
  function bruteForcePlays(state: GameState, seat: Seat): Set<string> {
    const runes = state.players[seat].base.filter(
      (id) => DEFS[state.cards[id]!.defId]!.type === "rune",
    );
    const payments: RuneActivation[][] = [];
    for (let mask = 0; mask < 4 ** runes.length; mask++) {
      const exhausts: RuneActivation[] = [];
      const recycles: RuneActivation[] = [];
      runes.forEach((runeId, i) => {
        const choice = Math.floor(mask / 4 ** i) % 4;
        if (choice & 1) exhausts.push({ runeId, ability: "exhaust" });
        if (choice & 2) recycles.push({ runeId, ability: "recycle" });
      });
      payments.push([...exhausts, ...recycles]);
    }
    const plays = new Set<string>();
    const zones = state.players[seat];
    for (const cardId of [...zones.hand, ...zones.championZone]) {
      const isUnit = DEFS[state.cards[cardId]!.defId]!.type === "unit";
      const locations: (PlayLocation | undefined)[] = isUnit
        ? validUnitPlayLocations(state, seat)
        : [undefined];
      for (const location of locations) {
        const ok = payments.some(
          (payWith) =>
            checkIntent(state, { type: "playCard", seat, cardId, location, payWith }, DEFS).ok,
        );
        if (ok) plays.add(JSON.stringify([cardId, location ?? null]));
      }
    }
    return plays;
  }

  const offered = (state: GameState, seat: Seat) =>
    new Set(
      legalIntents(state, seat, DEFS).flatMap((i) =>
        i.type === "playCard" ? [JSON.stringify([i.cardId, i.location ?? null])] : [],
      ),
    );

  const main = buildState({
    p1: {
      hand: ["a-unit-1", "a-unit-3", "a-unit-5", "a-gear", "a-spell", "a-reaction"],
      champion: "a-champion",
      runes: ["a-rune-fury", "a-rune-calm", "a-rune-calm"],
      exhaustedRunes: ["a-rune-fury"],
    },
  });
  const controlled: GameState = {
    ...main,
    battlefields: main.battlefields.map((bf, i) => (i === 0 ? { ...bf, controller: "p1" } : bf)),
  };

  it.each([
    ["Main Phase", main],
    ["Main Phase, a battlefield controlled", controlled],
    ["Main Phase, universal Power in the pool", withPool(main, { universal: 1 })],
    [
      "Main Phase, Energy and calm Power in the pool",
      withPool(main, { energy: 1, power: { ...main.runePools.p1.power, calm: 1 } }),
    ],
  ])("matches the brute force: %s", (_, state) => {
    const expected = bruteForcePlays(state, "p1");
    expect(expected.size).toBeGreaterThan(0);
    expect(offered(state, "p1")).toEqual(expected);
  });
});
