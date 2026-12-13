import { castDraft, produce, type Draft } from "immer";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyIntent,
  assertConservation,
  drawCards,
  engineRules,
  InternalEngineError,
  MAX_REPLACEMENT_DEPTH,
  moveCard,
  opponentOf,
  perform,
  shuffle,
  type CardInstanceId,
  type ExecutedEvent,
  type EngineRules,
  type GameEvent,
  type GameState,
  type ReplaceableEvent,
  type ReplacementEffect,
  type ReplacementKind,
  type Seat,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

/* ---------------------------------------------------------------- */
/*  Helpers                                                         */
/* ---------------------------------------------------------------- */

/** The replacement kinds a test adds (`fakeKind`); cleared after each test. */
let extraKinds: Record<string, ReplacementKind> = {};
afterEach(() => {
  extraKinds = {};
});

/** The rules of the current test: the default ones plus its fake kinds. */
const rules = (): EngineRules => engineRules({ replacementKinds: extraKinds });

/** Add a fake kind for this test only. */
function fakeKind(name: string, kind: ReplacementKind): void {
  extraKinds = { ...extraKinds, [name]: kind };
}

const isDraw = (event: ReplaceableEvent) =>
  event.kind === "takeFromMainDeck" && event.to === "hand";

function effect(
  id: string,
  kind: string,
  timestamp = 1,
  extra: Partial<ReplacementEffect> = {},
): ReplacementEffect {
  return { id, kind, timestamp, sourceId: null, controller: "p1", ...extra };
}

function withEffects(state: GameState, ...effects: ReplacementEffect[]): GameState {
  return { ...state, replacements: [...state.replacements, ...effects] };
}

/** `makeState` with `extra` more cards on the bottom of p1's Main Deck. */
function withDeck(state: GameState, extra: number): GameState {
  return produce(state, (draft) => {
    for (let i = 0; i < extra; i++) {
      const id = `x${i}` as CardInstanceId;
      draft.cards[id] = {
        id,
        defId: "unit",
        owner: "p1",
        controller: "p1",
        exhausted: false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      };
      draft.players.p1.mainDeck.push(id);
    }
  });
}

function draw(state: GameState, seat: Seat, count: number) {
  let executed: ExecutedEvent[] = [];
  const events: GameEvent[] = [];
  const next = produce(state, (draft) => {
    executed = perform(
      draft,
      { kind: "takeFromMainDeck", seat, count, to: "hand" },
      { rules: rules(), events },
    );
  });
  return { state: next, executed, events };
}

/* ---------------------------------------------------------------- */
/*  Burn Out migrated                                               */
/* ---------------------------------------------------------------- */

/** `drawCards` before the migration (F1, with the #75 `pointsGained`): the reference behavior. */
function legacyDrawCards(
  draft: Draft<GameState>,
  seat: Seat,
  count: number,
  events: GameEvent[],
): CardInstanceId[] {
  const drawn: CardInstanceId[] = [];
  for (let i = 0; i < count; i++) {
    if (draft.players[seat].mainDeck.length === 0) {
      const trash = [...draft.players[seat].trash];
      let order = trash;
      if (trash.length > 1) {
        const shuffled = shuffle(draft.rng, trash);
        draft.rng = shuffled.rng;
        order = shuffled.items;
      }
      for (const id of order) moveCard(draft, id, { zone: "mainDeck", seat, position: "bottom" });
      const pointTo = opponentOf(seat);
      draft.players[pointTo].points += 1;
      events.push({ kind: "burnOut", seat, recycled: trash.length, pointTo });
      events.push({ kind: "pointsGained", seat: pointTo, amount: 1 });
    }
    const top = draft.players[seat].mainDeck[0];
    if (top === undefined) continue;
    drawn.push(moveCard(draft, top, { zone: "hand", seat }));
  }
  return drawn;
}

/** p1 with `deck` cards in the Main Deck and `trash` in the trash. */
function deckAndTrash(deck: number, trash: number): GameState {
  return produce(withDeck(makeState(5), 6), (draft) => {
    const zones = draft.players.p1;
    const all = zones.mainDeck.splice(0);
    zones.mainDeck.push(...all.splice(0, deck));
    zones.trash.push(...all.splice(0, trash));
    zones.banishment.push(...all);
  });
}

describe("Burn Out through the replacement pipeline (432, 369.2)", () => {
  const cases: [number, number, number][] = [];
  for (const deck of [0, 1, 2]) {
    for (const trash of [0, 1, 3]) {
      // Only draws the deck and the trash cover: past that, 432.3 repeats the
      // Burn Out (burn-out-repeat.test.ts) where F1 gave one point per card.
      for (const count of [1, 2, 4, 6]) if (count <= deck + trash) cases.push([deck, trash, count]);
    }
  }

  it.each(cases)(
    "deck %i, trash %i, draw %i: same state, events and rng as the F1 drawCards",
    (deck, trash, count) => {
      const state = deckAndTrash(deck, trash);
      const oldEvents: GameEvent[] = [];
      let oldDrawn: CardInstanceId[] = [];
      const expected = produce(state, (draft) => {
        oldDrawn = legacyDrawCards(draft, "p1", count, oldEvents);
      });
      const newEvents: GameEvent[] = [];
      let newDrawn: CardInstanceId[] = [];
      const actual = produce(state, (draft) => {
        newDrawn = drawCards(draft, "p1", count, rules(), newEvents);
      });
      expect(actual).toEqual(expected);
      expect(newEvents).toEqual(oldEvents);
      expect(newDrawn).toEqual(oldDrawn);
      assertConservation(actual);
    },
  );

  it("a draw within the deck is one executed take, with no Burn Out", () => {
    const { executed, events } = draw(makeState(), "p1", 2);
    expect(executed.map((e) => e.event)).toEqual([
      { kind: "takeFromMainDeck", seat: "p1", count: 2, to: "hand" },
    ]);
    expect(executed[0]!.cards).toHaveLength(2);
    expect(events).toEqual([]);
  });

  it("splits into take what there is, Burn Out, take the rest (432.1.a, 432.2)", () => {
    const { executed } = draw(deckAndTrash(1, 3), "p1", 3);
    expect(executed.map((e) => e.event)).toEqual([
      { kind: "takeFromMainDeck", seat: "p1", count: 1, to: "hand" },
      { kind: "burnOut", seat: "p1", first: true, rest: 2, to: "hand" },
      { kind: "takeFromMainDeck", seat: "p1", count: 2, to: "hand" },
    ]);
  });
});

/* ---------------------------------------------------------------- */
/*  370.2 and the depth limit                                       */
/* ---------------------------------------------------------------- */

describe("perform and 370.2", () => {
  it("a 'draw → draw 2' interceptor draws 2 and does not apply to the draw it made", () => {
    const replace = vi.fn((event: ReplaceableEvent) =>
      event.kind === "takeFromMainDeck" ? [{ ...event, count: event.count + 1 }] : [event],
    );
    fakeKind("test:drawMore", { applies: isDraw, replace });
    const state = withEffects(withDeck(makeState(), 4), effect("e1", "test:drawMore"));
    const handBefore = state.players.p1.hand.length;

    const { state: after, executed } = draw(state, "p1", 1);

    expect(replace).toHaveBeenCalledTimes(1);
    expect(executed.map((e) => e.event)).toEqual([
      { kind: "takeFromMainDeck", seat: "p1", count: 2, to: "hand" },
    ]);
    expect(after.players.p1.hand).toHaveLength(handBefore + 2);
    expect(after.players.p1.mainDeck).toHaveLength(state.players.p1.mainDeck.length - 2);
  });

  it("two interceptors handing the event to each other stop after one application each", () => {
    const same = (event: ReplaceableEvent) => [event];
    const a = vi.fn(same);
    const b = vi.fn(same);
    fakeKind("test:a", { applies: isDraw, replace: a });
    fakeKind("test:b", { applies: isDraw, replace: b });
    const state = withEffects(makeState(), effect("a", "test:a", 1), effect("b", "test:b", 2));

    const { state: after, executed } = draw(state, "p1", 1);

    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    expect(a.mock.invocationCallOrder[0]).toBeLessThan(b.mock.invocationCallOrder[0]!);
    expect(executed).toHaveLength(1);
    expect(after.players.p1.hand).toHaveLength(state.players.p1.hand.length + 1);
  });

  it("applies effects by timestamp, not by their order in the state", () => {
    const calls: string[] = [];
    fakeKind("test:log", {
      applies: isDraw,
      replace: (event, _state, self) => {
        calls.push(self.id);
        return [event];
      },
    });
    const state = withEffects(
      makeState(),
      effect("late", "test:log", 9),
      effect("early", "test:log", 3),
    );
    draw(state, "p1", 1);
    expect(calls).toEqual(["early", "late"]);
  });

  it(`a broken interceptor that keeps spawning new ones throws at depth ${MAX_REPLACEMENT_DEPTH + 1}`, () => {
    let spawned = 0;
    let target: Draft<GameState> | null = null;
    const replace = vi.fn((event: ReplaceableEvent) => {
      // Bug on purpose: a fresh interceptor every step dodges 370.2.
      spawned += 1;
      target!.replacements.push(castDraft(effect(`spawn${spawned}`, "test:spawner", 1 + spawned)));
      return [event];
    });
    fakeKind("test:spawner", { applies: isDraw, replace });
    const state = withEffects(makeState(), effect("spawn0", "test:spawner"));

    expect(() =>
      produce(state, (draft) => {
        target = draft;
        perform(
          draft,
          { kind: "takeFromMainDeck", seat: "p1", count: 1, to: "hand" },
          { rules: rules() },
        );
      }),
    ).toThrow(InternalEngineError);
    expect(replace).toHaveBeenCalledTimes(MAX_REPLACEMENT_DEPTH);
  });

  it(`a chain of exactly ${MAX_REPLACEMENT_DEPTH} replacements is fine`, () => {
    fakeKind("test:relay", { applies: isDraw, replace: (event) => [event] });
    const effects = Array.from({ length: MAX_REPLACEMENT_DEPTH }, (_, i) =>
      effect(`r${i}`, "test:relay", i),
    );
    const { executed } = draw(withEffects(makeState(), ...effects), "p1", 1);
    expect(executed).toHaveLength(1);
  });

  it("an unknown kind in the state is an engine bug", () => {
    const state = withEffects(makeState(), effect("x", "test:missing"));
    expect(() => draw(state, "p1", 1)).toThrow(InternalEngineError);
  });

  it("two effects with the same id are an engine bug", () => {
    fakeKind("test:relay2", { applies: isDraw, replace: (event) => [event] });
    const state = withEffects(
      makeState(),
      effect("dup", "test:relay2"),
      effect("dup", "test:relay2"),
    );
    expect(() => draw(state, "p1", 1)).toThrow(InternalEngineError);
  });

  it("drawCards returns only the cards that went to the hand", () => {
    fakeKind("test:mill", {
      applies: isDraw,
      replace: (event) => (event.kind === "takeFromMainDeck" ? [{ ...event, to: "trash" }] : []),
    });
    const state = withEffects(makeState(), effect("mill", "test:mill"));
    let drawn: CardInstanceId[] = [];
    const after = produce(state, (draft) => {
      drawn = drawCards(draft, "p1", 1, rules());
    });
    expect(drawn).toEqual([]);
    expect(after.players.p1.trash).toHaveLength(1);
    expect(after.players.p1.hand).toEqual(state.players.p1.hand);
  });

  it("performs an entrance as a new board object", () => {
    const state = produce(makeState(), (draft) => {
      perform(
        draft,
        {
          kind: "enterBoard",
          card: "c1" as CardInstanceId,
          exhausted: false,
          location: { kind: "base", seat: "p1" },
        },
        { rules: rules() },
      );
    });
    expect(state.players.p1.mainDeck).not.toContain("c1");
    expect(state.players.p1.base).toHaveLength(2);
    expect(state.cards[state.players.p1.base[1]!]!.exhausted).toBe(false);
  });
});

/* ---------------------------------------------------------------- */
/*  Replaced by nothing, once each turn                             */
/* ---------------------------------------------------------------- */

describe("replacing with nothing (370.1.a.1) and once each turn (371)", () => {
  function skipDraws(): void {
    fakeKind("test:skipDraw", { applies: isDraw, replace: () => [] });
  }

  it("a draw replaced by nothing does not happen and executes no event", () => {
    skipDraws();
    const state = withEffects(makeState(), effect("skip", "test:skipDraw"));
    const events: GameEvent[] = [];
    let drawn: CardInstanceId[] = [];
    const after = produce(state, (draft) => {
      drawn = drawCards(draft, "p1", 1, rules(), events);
    });
    expect(drawn).toEqual([]);
    expect(after.players.p1).toEqual(state.players.p1);
    expect(events).toEqual([]);
    expect(draw(state, "p1", 1).executed).toEqual([]);
  });

  it("replacing the draw from an empty deck by nothing also skips the Burn Out", () => {
    skipDraws();
    const state = withEffects(deckAndTrash(0, 3), effect("skip", "test:skipDraw"));
    const { state: after, events, executed } = draw(state, "p1", 1);
    expect(executed).toEqual([]);
    expect(events).toEqual([]);
    expect(after.players.p2.points).toBe(0);
  });

  it("a once-each-turn interceptor applies to the first event of the turn only, and again next turn", () => {
    skipDraws();
    const once = effect("once", "test:skipDraw", 1, { uses: { perTurn: 1, usedThisTurn: 0 } });
    const state = withEffects(withDeck(makeState(), 4), once);

    // Turn 1 (p1): the first draw is skipped, the second happens.
    const first = draw(state, "p1", 1);
    expect(first.executed).toEqual([]);
    expect(first.state.replacements[0]!.uses).toEqual({ perTurn: 1, usedThisTurn: 1 });
    const second = draw(first.state, "p1", 1);
    expect(second.executed).toHaveLength(1);
    expect(second.state.players.p1.hand).toHaveLength(state.players.p1.hand.length + 1);

    // Turn 2 (p2): the counter starts over, so p2's Draw Phase draw is skipped.
    const p2Hand = second.state.players.p2.hand;
    const turn2 = applyIntent(second.state, { type: "endTurn", seat: "p1" }, DEFS, rules()).state;
    expect(turn2.turn).toMatchObject({ turnPlayer: "p2", phase: "main" });
    expect(turn2.players.p2.hand).toEqual(p2Hand);
    expect(turn2.replacements[0]!.uses).toEqual({ perTurn: 1, usedThisTurn: 1 });
    // ...and the next draw of that turn happens.
    expect(draw(turn2, "p2", 1).executed).toHaveLength(1);
  });

  it("'N times each turn' applies N times", () => {
    skipDraws();
    const twice = effect("twice", "test:skipDraw", 1, { uses: { perTurn: 2, usedThisTurn: 0 } });
    let state = withEffects(withDeck(makeState(), 4), twice);
    const results: number[] = [];
    for (let i = 0; i < 3; i++) {
      const step = draw(state, "p1", 1);
      results.push(step.executed.length);
      state = step.state;
    }
    expect(results).toEqual([0, 0, 1]);
  });
});
