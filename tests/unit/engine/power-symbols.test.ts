import { describe, expect, it } from "vitest";
import {
  applyIntent,
  canonicalPayment,
  emptyRunePool,
  IllegalIntentError,
  legalIntents,
  payCost,
  resolveSymbols,
  type CardDefinitionMap,
  type Cost,
  type Domain,
  type GameState,
  type PowerSymbol,
  type RunePool,
} from "@/lib/sim/engine";
import { buildState } from "./fixtures/build-state";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";

function pool(partial: Partial<Omit<RunePool, "power">> & { power?: Partial<RunePool["power"]> }) {
  const empty = emptyRunePool();
  return {
    energy: partial.energy ?? 0,
    universal: partial.universal ?? 0,
    power: { ...empty.power, ...partial.power },
  } satisfies RunePool;
}

const cost = (energy: number, power: readonly PowerSymbol[]): Cost => ({ energy, power });

function paid(result: RunePool | IllegalIntentError): RunePool {
  if (result instanceof IllegalIntentError) throw result;
  return result;
}

function expectCannotPay(result: RunePool | IllegalIntentError): void {
  expect(result).toBeInstanceOf(IllegalIntentError);
  expect((result as IllegalIntentError).code).toBe("cannot_pay_cost");
}

const FURY: readonly Domain[] = ["fury"];
const CALM_CHAOS: readonly Domain[] = ["calm", "chaos"];

describe("resolveSymbols (135.2.e.4–135.2.e.6)", () => {
  it("keeps a domain symbol fixed", () => {
    expect(resolveSymbols(cost(0, ["body"]), CALM_CHAOS)).toEqual([
      { kind: "domain", domain: "body" },
    ]);
  });

  it("turns [C] of a single-domain card into that domain (135.2.e.6)", () => {
    expect(resolveSymbols(cost(1, ["C"]), FURY)).toEqual([{ kind: "domain", domain: "fury" }]);
  });

  it("turns [C] of a card without a domain into [A] (135.2.e.6.b)", () => {
    expect(resolveSymbols(cost(1, ["C"]), [])).toEqual([{ kind: "any" }]);
  });

  it("turns [C] of a multi-domain card into the set of its domains (135.2.e.6.c)", () => {
    expect(resolveSymbols(cost(1, ["C", "C"]), CALM_CHAOS)).toEqual([
      { kind: "anyOf", domains: ["calm", "chaos"] },
      { kind: "anyOf", domains: ["calm", "chaos"] },
    ]);
  });

  it("keeps [A] as any domain (135.2.e.5.a)", () => {
    expect(resolveSymbols(cost(0, ["A"]), FURY)).toEqual([{ kind: "any" }]);
  });

  it("rejects an unknown symbol as an engine bug", () => {
    const bad = { energy: 0, power: ["void"] as unknown as PowerSymbol[] };
    expect(() => resolveSymbols(bad, FURY)).toThrow(RangeError);
  });
});

describe("payCost with [C] and [A] (131.3, 135.2.e, 163.2.b)", () => {
  it("{1, [C]} on a Fury card pays with R and fails with G", () => {
    expect(paid(payCost(pool({ energy: 1, power: { fury: 1 } }), cost(1, ["C"]), FURY))).toEqual(
      emptyRunePool(),
    );
    expectCannotPay(payCost(pool({ energy: 1, power: { calm: 1 } }), cost(1, ["C"]), FURY));
  });

  it("{1, [C]} on a Calm/Chaos card pays with G or P and fails with only R (Defiant Dance)", () => {
    const dance = cost(1, ["C"]);
    expect(paid(payCost(pool({ energy: 1, power: { calm: 1 } }), dance, CALM_CHAOS))).toEqual(
      emptyRunePool(),
    );
    expect(paid(payCost(pool({ energy: 1, power: { chaos: 1 } }), dance, CALM_CHAOS))).toEqual(
      emptyRunePool(),
    );
    expectCannotPay(payCost(pool({ energy: 1, power: { fury: 1 } }), dance, CALM_CHAOS));
  });

  it("[A] pays with any domain's Power and with universal Power", () => {
    for (const domain of ["fury", "calm", "mind", "body", "chaos", "order"] as const) {
      expect(paid(payCost(pool({ power: { [domain]: 1 } }), cost(0, ["A"]), FURY))).toEqual(
        emptyRunePool(),
      );
    }
    expect(paid(payCost(pool({ universal: 1 }), cost(0, ["A"]), FURY))).toEqual(emptyRunePool());
    expectCannotPay(payCost(pool({ energy: 3 }), cost(0, ["A"]), FURY));
  });

  it("[C] on a card without a domain behaves as [A]", () => {
    for (const p of [pool({ power: { order: 1 } }), pool({ power: { mind: 1 } })]) {
      expect(paid(payCost(p, cost(0, ["C"]), []))).toEqual(emptyRunePool());
    }
    expect(paid(payCost(pool({ universal: 1 }), cost(0, ["C"]), []))).toEqual(emptyRunePool());
    expectCannotPay(payCost(pool({}), cost(0, ["C"]), []));
  });

  it("{0, [R, A]} pays with {R, universal} and with {universal, B}", () => {
    const rAny = cost(0, ["fury", "A"]);
    expect(paid(payCost(pool({ universal: 1, power: { fury: 1 } }), rAny, FURY))).toEqual(
      emptyRunePool(),
    );
    expect(paid(payCost(pool({ universal: 1, power: { mind: 1 } }), rAny, FURY))).toEqual(
      emptyRunePool(),
    );
  });

  it("spends domain Power before universal Power on [C] and [A]", () => {
    const result = paid(
      payCost(pool({ universal: 1, power: { calm: 1, body: 1 } }), cost(0, ["C", "A"]), CALM_CHAOS),
    );
    expect(result).toEqual(pool({ universal: 1 }));
  });

  it("pays fixed symbols first, so [A] does not take the Power a domain symbol needs", () => {
    // [A] first in the list; if it took the R, [R] would be left unpaid.
    const result = paid(
      payCost(pool({ power: { fury: 1, mind: 1 } }), cost(0, ["A", "fury"]), FURY),
    );
    expect(result).toEqual(emptyRunePool());
  });

  it("pays [C] before [A], so [A] does not take the Power [C] needs", () => {
    const result = paid(
      payCost(pool({ power: { calm: 1, mind: 1 } }), cost(0, ["A", "C"]), CALM_CHAOS),
    );
    expect(result).toEqual(emptyRunePool());
  });

  it("an ambiguous [C] takes the domain with more left in the pool, ties by DOMAINS order", () => {
    // G/P card, pool G:1 P:2 → spend P (more left).
    expect(
      paid(payCost(pool({ power: { calm: 1, chaos: 2 } }), cost(0, ["C"]), CALM_CHAOS)),
    ).toEqual(pool({ power: { calm: 1, chaos: 1 } }));
    // Tie G:1 P:1 → calm comes before chaos in DOMAINS.
    expect(
      paid(payCost(pool({ power: { calm: 1, chaos: 1 } }), cost(0, ["C"]), CALM_CHAOS)),
    ).toEqual(pool({ power: { chaos: 1 } }));
    // [A] uses the same rule over every domain.
    expect(paid(payCost(pool({ power: { mind: 1, order: 3 } }), cost(0, ["A"]), FURY))).toEqual(
      pool({ power: { mind: 1, order: 2 } }),
    );
  });

  it("pays two [C] of a G/P card with one G and one P", () => {
    expect(
      paid(payCost(pool({ power: { calm: 1, chaos: 1 } }), cost(0, ["C", "C"]), CALM_CHAOS)),
    ).toEqual(emptyRunePool());
  });

  it("keeps fixed-domain costs paying as before when no card domains are given", () => {
    expect(paid(payCost(pool({ energy: 2, power: { fury: 1 } }), cost(2, ["fury"])))).toEqual(
      emptyRunePool(),
    );
  });

  it("does not mutate the input pool or cost", () => {
    const input = Object.freeze(pool({ energy: 1, universal: 1, power: { calm: 1, chaos: 1 } }));
    const snapshot = structuredClone(input);
    const c = Object.freeze(cost(1, Object.freeze(["C", "A", "C"]) as readonly PowerSymbol[]));
    const result = paid(payCost(input, c, CALM_CHAOS));
    expect(input).toEqual(snapshot);
    expect(c).toEqual({ energy: 1, power: ["C", "A", "C"] });
    expect(result).toEqual(emptyRunePool());
  });

  describe("explicit allocation", () => {
    it("pays each symbol from the source it names", () => {
      const input = pool({ power: { calm: 1, chaos: 2 } });
      // The default would spend chaos; the allocation asks for calm.
      expect(paid(payCost(input, cost(0, ["C"]), CALM_CHAOS, { allocation: ["calm"] }))).toEqual(
        pool({ power: { chaos: 2 } }),
      );
      expect(
        paid(
          payCost(pool({ universal: 1, power: { fury: 1 } }), cost(0, ["fury"]), FURY, {
            allocation: ["universal"],
          }),
        ),
      ).toEqual(pool({ power: { fury: 1 } }));
    });

    it("rejects a source the symbol does not accept or the pool does not hold", () => {
      expectCannotPay(
        payCost(pool({ power: { fury: 1 } }), cost(0, ["C"]), CALM_CHAOS, {
          allocation: ["fury"],
        }),
      );
      expectCannotPay(
        payCost(pool({ power: { calm: 1 } }), cost(0, ["C", "C"]), CALM_CHAOS, {
          allocation: ["calm", "calm"],
        }),
      );
      expectCannotPay(
        payCost(pool({ power: { calm: 1 } }), cost(0, ["C"]), CALM_CHAOS, {
          allocation: ["universal"],
        }),
      );
    });

    it("rejects an allocation whose length differs from the Power symbols", () => {
      expectCannotPay(
        payCost(pool({ power: { calm: 2 } }), cost(0, ["C"]), CALM_CHAOS, {
          allocation: ["calm", "calm"],
        }),
      );
    });
  });
});

describe("playing a multi-domain card with [C]", () => {
  const DANCE_DEFS: CardDefinitionMap = {
    ...DECK_DEFS,
    dance: {
      id: "dance",
      name: "Test Dance",
      type: "spell",
      domains: ["calm", "chaos"],
      energyCost: 0,
      powerCost: ["C"],
      timing: "reaction",
      tags: [],
    },
  };

  function withDance(runes: readonly string[]): GameState {
    return buildState({ p1: { hand: ["dance"], runes } });
  }

  it("canonicalPayment recycles a rune of either of the card's domains", () => {
    const state = withDance(["a-rune-calm"]);
    const [calm] = state.players.p1.base;
    expect(canonicalPayment(state, "p1", cost(0, ["C"]), DANCE_DEFS, CALM_CHAOS)).toEqual([
      { runeId: calm, ability: "recycle" },
    ]);
  });

  it("canonicalPayment returns null when no rune fits the card's domains", () => {
    const state = withDance(["a-rune-fury"]);
    expect(canonicalPayment(state, "p1", cost(0, ["C"]), DANCE_DEFS, CALM_CHAOS)).toBeNull();
  });

  it("canonicalPayment covers [A] from any rune and keeps fixed symbols first", () => {
    const state = withDance(["a-rune-calm", "a-rune-fury"]);
    const [calm, fury] = state.players.p1.base;
    const payment = canonicalPayment(state, "p1", cost(0, ["A", "fury"]), DANCE_DEFS, []);
    expect(payment).toHaveLength(2);
    expect(payment).toEqual(
      expect.arrayContaining([
        { runeId: calm, ability: "recycle" },
        { runeId: fury, ability: "recycle" },
      ]),
    );
  });

  it("legalIntents offers the play and applyIntent pays it with the Calm rune", () => {
    const state = withDance(["a-rune-calm"]);
    const [dance] = state.players.p1.hand;
    const [calm] = state.players.p1.base;
    const play = legalIntents(state, "p1", DANCE_DEFS).find(
      (intent) => intent.type === "playCard" && intent.cardId === dance,
    );
    expect(play).toEqual({
      type: "playCard",
      seat: "p1",
      cardId: dance,
      payWith: [{ runeId: calm, ability: "recycle" }],
    });
    const next = applyIntent(state, play!, DANCE_DEFS).state;
    expect(next.runePools.p1).toEqual(emptyRunePool());
  });

  it("legalIntents does not offer the play with only a Fury rune", () => {
    const state = withDance(["a-rune-fury"]);
    const [dance] = state.players.p1.hand;
    expect(
      legalIntents(state, "p1", DANCE_DEFS).some(
        (intent) => intent.type === "playCard" && intent.cardId === dance,
      ),
    ).toBe(false);
  });
});
