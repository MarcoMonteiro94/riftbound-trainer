import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  affectedSeat,
  applyIntent,
  DEFAULT_RULES,
  hashState,
  killUnits,
  projectState,
  type CardDefinitionMap,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";
import { buildState } from "./fixtures/build-state";

// Rule 372: when more than one replacement effect applies to the same event,
// the controller of the object acted on chooses the order. Each pick is a
// `chooseMode` decision (options "0", "1", … = the candidates in timestamp
// order) answered with a normal `decide`, so replaying the intent log
// reproduces the same game.

const exhaustOnEntry = (id: string, exhausted: boolean) =>
  ({
    id,
    kind: "replacement",
    event: "enterBoard",
    filter: { self: true },
    mode: "as",
    replaceWith: [{ kind: "modifyEntry", exhausted }],
  }) as const;

/** A free unit whose two entrance replacements disagree: the one applied last wins. */
function twoReplacements(extra: Partial<Record<"ready" | "exhaust", object>> = {}) {
  const state = makeState();
  const cardId = state.players.p1.hand[0]!;
  const defs: CardDefinitionMap = {
    ...DEFS,
    unit: {
      ...DEFS.unit!,
      energyCost: 0,
      powerCost: [],
      abilities: [
        { ...exhaustOnEntry("ready", false), ...extra.ready },
        { ...exhaustOnEntry("exhaust", true), ...extra.exhaust },
      ],
    },
  };
  const play: IntentInput = { type: "playCard", seat: "p1", cardId };
  return { state, defs, play };
}

const entered = (before: GameState, after: GameState) =>
  after.cards[after.players.p1.base.find((id) => !before.players.p1.base.includes(id))!]!;

function decide(state: GameState, defs: CardDefinitionMap, seat: Seat, answer: unknown) {
  const decision = state.pendingDecision!;
  return applyIntent(
    state,
    { type: "decide", seat, decisionId: decision.id, answer } as IntentInput,
    defs,
  );
}

describe("order of replacement effects chosen by the affected player (372)", () => {
  it("asks the controller of the affected unit to order two applicable replacements", () => {
    const { state, defs, play } = twoReplacements();

    const asked = applyIntent(state, play, defs);

    const decision = asked.state.pendingDecision!;
    expect(decision.kind).toBe("chooseMode");
    expect(decision.seat).toBe("p1");
    expect(decision.options).toEqual(["0", "1"]);
    expect(decision.params).toMatchObject({ pick: 1, replacementOrder: true });
    expect(decision.params.replacementSources).toEqual(["Test Unit", "Test Unit"]);
    // Nothing happened yet: the card is still in the hand.
    expect(asked.state.players.p1.hand).toContain(play.type === "playCard" ? play.cardId : "");
    expect(asked.events.some((event) => event.kind === "decisionRequested")).toBe(true);
  });

  it("applies the chosen one first: the other has the last word", () => {
    const { state, defs, play } = twoReplacements();
    const asked = applyIntent(state, play, defs).state;

    // Candidates are in timestamp order, ties by id: "ready" (0), "exhaust" (1).
    const readyLast = decide(asked, defs, "p1", ["1"]).state;
    expect(readyLast.pendingDecision).toBeNull();
    expect(entered(state, readyLast).exhausted).toBe(false);

    const exhaustLast = decide(asked, defs, "p1", ["0"]).state;
    expect(exhaustLast.pendingDecision).toBeNull();
    expect(entered(state, exhaustLast).exhausted).toBe(true);
  });

  it("does not ask with a single applicable replacement", () => {
    const { state, defs, play } = twoReplacements();
    const single: CardDefinitionMap = {
      ...defs,
      unit: { ...defs.unit!, abilities: [exhaustOnEntry("only", false)] },
    };
    const after = applyIntent(state, play, single).state;
    expect(after.pendingDecision).toBeNull();
    expect(entered(state, after).exhausted).toBe(false);
  });

  it("asks again among the remaining effects and replays every choice after JSON restore", () => {
    const { state, defs, play } = twoReplacements();
    const three: CardDefinitionMap = {
      ...defs,
      unit: {
        ...defs.unit!,
        abilities: [
          exhaustOnEntry("first", false),
          exhaustOnEntry("second", true),
          exhaustOnEntry("third", false),
        ],
      },
    };
    const asked = applyIntent(state, play, three).state;
    expect(asked.pendingDecision?.options).toEqual(["0", "1", "2"]);
    const next = decide(asked, three, "p1", ["2"]).state;
    expect(next.pendingDecision?.options).toEqual(["0", "1"]);
    expect(next.pendingDecision?.id).not.toBe(asked.pendingDecision?.id);
    const restored = JSON.parse(JSON.stringify(next)) as GameState;
    const final = decide(next, three, "p1", ["0"]);
    expect(final.state.pendingDecision).toBeNull();
    expect(entered(state, final.state).exhausted).toBe(true);
    expect(decide(restored, three, "p1", ["0"])).toEqual(final);
    expect(entered(state, decide(next, three, "p1", ["1"]).state).exhausted).toBe(false);
  });

  it("rejects an answer that is not one of the candidates", () => {
    const { state, defs, play } = twoReplacements();
    const asked = applyIntent(state, play, defs).state;
    for (const answer of [["2"], ["0", "1"], "0", 0, true, []]) {
      expect(() => decide(asked, defs, "p1", answer)).toThrow();
    }
    expect(() => decide(asked, defs, "p2", ["0"])).toThrow();
  });

  it("asks again for the 'may' of the chosen effect and keeps asking while two apply", () => {
    const { state, defs, play } = twoReplacements({ exhaust: { may: true } });
    // Pick "exhaust" first (index 1): it is a "may", asked next.
    let current = decide(applyIntent(state, play, defs).state, defs, "p1", ["1"]).state;
    expect(current.pendingDecision?.kind).toBe("yesNo");
    // Declined: "ready" is the only one left, so no second order question.
    current = decide(current, defs, "p1", false).state;
    expect(current.pendingDecision).toBeNull();
    expect(entered(state, current).exhausted).toBe(false);

    // Accepted: "exhaust" applies, then "ready" is the only one left.
    let accepted = decide(applyIntent(state, play, defs).state, defs, "p1", ["1"]).state;
    accepted = decide(accepted, defs, "p1", true).state;
    expect(accepted.pendingDecision).toBeNull();
    expect(entered(state, accepted).exhausted).toBe(false);

    // Picking "ready" first and then "exhaust" last gives the opposite result.
    let readyFirst = decide(applyIntent(state, play, defs).state, defs, "p1", ["0"]).state;
    readyFirst = decide(readyFirst, defs, "p1", true).state;
    expect(entered(state, readyFirst).exhausted).toBe(true);
  });

  it("replays deterministically from the same intents (restored from JSON too)", () => {
    const { state, defs, play } = twoReplacements();
    const run = (start: GameState) => {
      const asked = applyIntent(start, play, defs).state;
      return decide(asked, defs, "p1", ["0"]);
    };
    const first = run(state);
    const second = run(JSON.parse(JSON.stringify(state)) as GameState);
    expect(hashState(second.state)).toBe(hashState(first.state));
    expect(second.events).toEqual(first.events);
    // The decision itself is a pure function of the state it was asked in.
    const asked = applyIntent(state, play, defs).state;
    const restored = JSON.parse(JSON.stringify(asked)) as GameState;
    expect(decide(restored, defs, "p1", ["1"])).toEqual(decide(asked, defs, "p1", ["1"]));
  });

  it("shows the opponent only that a replacement decision is pending", () => {
    const { state, defs, play } = twoReplacements();
    const asked = applyIntent(state, play, defs).state;
    const seen = projectState(asked, "p2").pendingDecision!;
    expect(seen.options).toEqual([null, null]);
    expect(seen.params).toEqual({ replacement: true });
    expect(seen.resume).toEqual({});
  });
});

describe("who decides the order (372, 372.1, 372.2)", () => {
  it("uses battlefield control, falling back to the Turn Player when uncontrolled", () => {
    const state = buildState();
    const battlefield = state.battlefields.find((field) => field.owner === "p2")!;
    const event = { kind: "reveal", card: battlefield.card, seat: "p2" } as const;
    const uncontrolled = produce(state, (draft) => {
      draft.battlefields.find((field) => field.card === battlefield.card)!.controller = null;
    });
    expect(affectedSeat(uncontrolled, event)).toBe("p1");
    const controlled = produce(uncontrolled, (draft) => {
      draft.battlefields.find((field) => field.card === battlefield.card)!.controller = "p2";
    });
    expect(affectedSeat(controlled, event)).toBe("p2");
  });

  const killOfEnemy = (id: string) =>
    ({
      id,
      kind: "replacement",
      event: "kill",
      filter: { type: "unit", controller: "enemy" },
      mode: "instead",
      replaceWith: "skip",
    }) as const;

  it("is the controller of the object acted on, not the controller of the effects", () => {
    const before = makeState();
    const [a, b] = [before.players.p1.base[0]!, before.players.p1.hand[0]!];
    const victim = before.players.p2.base[0]!;
    const state = produce(before, (draft) => {
      for (const id of [a, b]) {
        draft.cards[id]!.defId = "guard";
      }
      draft.players.p1.base.push(b);
      draft.players.p1.hand = draft.players.p1.hand.filter((id) => id !== b);
    });
    const defs: CardDefinitionMap = {
      ...DEFS,
      guard: { ...DEFS.unit!, id: "guard", abilities: [killOfEnemy("guard")] },
    };
    const asked: { seat: Seat; sources: unknown }[] = [];
    const rules = {
      ...DEFAULT_RULES,
      replacementRuntime: {
        defs,
        chooseOrder: (seat: Seat, sources: readonly unknown[]) => {
          asked.push({ seat, sources });
          return sources.length - 1;
        },
      },
    };
    produce(state, (draft) => {
      killUnits(draft, [victim], { cause: "instruction", attributedTo: null, rules, defs }, []);
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]!.seat).toBe("p2");
    expect([...(asked[0]!.sources as string[])].sort()).toEqual([a, b].sort());
  });

  it("is the player acted on for a draw or a point, and the Turn Player with no controller", () => {
    const state = makeState();
    expect(
      affectedSeat(state, { kind: "takeFromMainDeck", seat: "p2", count: 1, to: "hand" }),
    ).toBe("p2");
    expect(
      affectedSeat(state, { kind: "gainPoints", seat: "p2", amount: 1, source: "burnOut" }),
    ).toBe("p2");
    const unit = state.players.p2.base[0]!;
    expect(affectedSeat(state, { kind: "recall", card: unit })).toBe("p2");
    expect(
      affectedSeat(state, {
        kind: "dealDamage",
        target: unit,
        amount: 1,
        source: null,
        responsible: "p1",
        combat: false,
      }),
    ).toBe("p2");
    const gone = "c999" as typeof unit;
    expect(affectedSeat(state, { kind: "recall", card: gone })).toBe(state.turn.turnPlayer);
  });
});
