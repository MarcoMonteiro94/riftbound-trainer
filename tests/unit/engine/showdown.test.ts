import { produce, type Draft } from "immer";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  CLEANUP_STEPS,
  cardInstanceId,
  IllegalIntentError,
  legalIntents,
  markCleanup,
  placeUnit,
  pushPending,
  engineRules,
  settleChain,
  turnState,
  type CardDefinitionMap,
  type CardInstanceId,
  type CleanupStep,
  type GameEvent,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { buildState } from "./fixtures/build-state";

/** The deck definitions plus free Action, Reaction and no-keyword spells. */
/** Test Chain Item types: a trigger with no effect, and an item whose resolution adds one. */
const RULES = engineRules({
  itemTypes: {
    testTrigger: { resolve: () => {} },
    spawnTrigger: {
      resolve: (draft, item) => {
        pushPending(draft, {
          kind: "ability",
          controller: item.controller,
          payload: { type: "testTrigger" },
          origin: "triggered",
        });
      },
    },
  },
});

const DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  "t-action": {
    id: "t-action",
    name: "t-action",
    type: "spell",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    timing: "action",
    tags: [],
  },
  "t-reaction": {
    id: "t-reaction",
    name: "t-reaction",
    type: "spell",
    domains: ["mind"],
    energyCost: 0,
    powerCost: [],
    timing: "reaction",
    tags: [],
  },
  "t-spell": {
    id: "t-spell",
    name: "t-spell",
    type: "spell",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    tags: [],
  },
};

function start(turnPlayer: Seat = "p1"): GameState {
  return buildState({
    turnPlayer,
    p1: { base: ["a-unit-1", "a-unit-2"], hand: ["t-action", "t-spell", "t-reaction"] },
    p2: { base: ["b-unit-1"], hand: ["t-action", "t-reaction"] },
  });
}

function bf(state: GameState, index = 0): CardInstanceId {
  return state.battlefields[index]!.card;
}

function unitsInBase(state: GameState, seat: Seat): CardInstanceId[] {
  return state.players[seat].base.filter((id) => DEFS[state.cards[id]!.defId]!.type === "unit");
}

function handCard(state: GameState, seat: Seat, defId: string): CardInstanceId {
  return state.players[seat].hand.find((id) => state.cards[id]!.defId === defId)!;
}

/**
 * Change the state as an effect would, then run the Tasks and FEPR the way
 * `applyIntent` does after a reducer.
 */
function effect(
  state: GameState,
  fn: (draft: Draft<GameState>) => void,
): { state: GameState; events: GameEvent[] } {
  let events: GameEvent[] = [];
  const next = produce(state, (draft) => {
    fn(draft);
    events = settleChain(draft, { defs: DEFS, rules: RULES });
  });
  assertConservation(next);
  return { state: next, events };
}

/** `seat` moves its `unit` to battlefield `index` (a Move: 319.8, 190.3.a.1). */
function move(state: GameState, seat: Seat, unit: CardInstanceId, index = 0) {
  return effect(state, (draft) => {
    placeUnit(draft, unit, { kind: "battlefield", id: draft.battlefields[index]!.card });
  });
}

function act(state: GameState, intent: IntentInput) {
  const result = applyIntent(state, intent, DEFS, RULES);
  return result;
}

const passFocus = (state: GameState, seat: Seat) => act(state, { type: "passFocus", seat });
const passPriority = (state: GameState, seat: Seat) => act(state, { type: "passPriority", seat });
const play = (state: GameState, seat: Seat, defId: string) =>
  act(state, { type: "playCard", seat, cardId: handCard(state, seat, defId) });

function rejection(fn: () => unknown): IllegalIntentError {
  try {
    fn();
  } catch (error) {
    if (error instanceof IllegalIntentError) return error;
    throw error;
  }
  throw new Error("expected a rejection");
}

const kinds = (events: readonly GameEvent[]) => events.map((e) => e.kind);

/** p1 moved a unit to the first (empty, uncontrolled) battlefield. */
function inShowdown() {
  const state = start();
  const unit = unitsInBase(state, "p1")[0]!;
  return { ...move(state, "p1", unit), unit };
}

const restore = { ...CLEANUP_STEPS };
afterEach(() => Object.assign(CLEANUP_STEPS, restore));

describe("Starting a Non-Combat Showdown (323.7, 323.11, 344–345, 335.1)", () => {
  it("p1 moving to an empty, uncontrolled battlefield starts a Showdown with Focus and Priority on p1", () => {
    const { state, events } = inShowdown();
    expect(state.showdown).toEqual({
      battlefield: bf(state),
      kind: "nonCombat",
      focus: "p1",
      focusPasses: [],
      united: [],
      combat: null,
    });
    expect(state.battlefields[0]!.contestedBy).toBe("p1");
    expect(state.battlefields[0]!.controller).toBeNull();
    expect(state.battlefields[0]!.staged.showdown).toBe(false);
    expect(state.chain.priority).toBe("p1");
    expect(turnState(state)).toEqual({ showdown: true, open: true });
    expect(kinds(events)).toContain("showdownStaged");
    expect(events).toContainEqual({ kind: "showdownStarted", battlefield: bf(state), focus: "p1" });
    // No decision with a single staged Showdown.
    expect(state.pendingDecision).toBeNull();
  });

  it("does not start while the chain is open (Neutral Closed); it starts once the chain empties", () => {
    let state = start();
    const unit = unitsInBase(state, "p1")[0]!;
    state = play(state, "p1", "t-reaction").state;
    expect(state.chain.items).toHaveLength(1);
    state = move(state, "p1", unit).state;
    expect(state.showdown).toBeNull();
    expect(state.battlefields[0]!.staged.showdown).toBe(true);
    state = passPriority(state, "p1").state;
    state = passPriority(state, "p2").state;
    expect(state.chain.items).toHaveLength(0);
    expect(state.showdown?.battlefield).toBe(bf(state));
    expect(state.showdown?.focus).toBe("p1");
  });

  it("unstages a Showdown whose applier no longer has units there (323.7.a)", () => {
    let state = start();
    const unit = unitsInBase(state, "p1")[0]!;
    state = play(state, "p1", "t-reaction").state;
    state = move(state, "p1", unit).state;
    expect(state.battlefields[0]!.staged.showdown).toBe(true);
    // The unit dies while the chain is still open.
    state = effect(state, (draft) => {
      draft.cards[unit]!.damage = 10;
      markCleanup(draft, "statusChange");
    }).state;
    expect(state.battlefields[0]!.staged.showdown).toBe(false);
    state = passPriority(state, "p1").state;
    state = passPriority(state, "p2").state;
    expect(state.showdown).toBeNull();
    expect(state.battlefields[0]!.contestedBy).toBeNull();
  });
});

describe("passFocus and the end of a Non-Combat Showdown (347–348.2)", () => {
  it("p1 and p2 pass Focus: p1 Conquers, the state goes back to Neutral Open with Priority on p1", () => {
    let { state } = inShowdown();
    const r1 = passFocus(state, "p1");
    state = r1.state;
    expect(state.showdown?.focus).toBe("p2");
    expect(state.showdown?.focusPasses).toEqual(["p1"]);
    expect(state.chain.priority).toBe("p2");
    expect(r1.events).toContainEqual({
      kind: "focusPassed",
      battlefield: bf(state),
      from: "p1",
      to: "p2",
    });

    const r2 = passFocus(state, "p2");
    state = r2.state;
    expect(state.showdown).toBeNull();
    expect(state.battlefields[0]!.controller).toBe("p1");
    expect(state.battlefields[0]!.contestedBy).toBeNull();
    expect(state.battlefields[0]!.staged).toEqual({ showdown: false, combat: false });
    expect(state.players.p1.points).toBe(1);
    expect(state.scoredThisTurn.p1).toEqual([bf(state)]);
    expect(turnState(state)).toEqual({ showdown: false, open: true });
    expect(state.chain.priority).toBe("p1");
    const ks = kinds(r2.events);
    expect(ks).toContain("controlEstablished");
    expect(ks).toContain("scored");
    expect(ks).toContain("showdownEnded");
    // #776: the Showdown ends first, then the Conquer it caused is read.
    expect(ks.indexOf("showdownEnded")).toBeLessThan(ks.indexOf("controlEstablished"));
  });

  it("a Conquer whose denied Final Point burns out to p2's win ends the game with no showdownEnded (196)", () => {
    const shown = inShowdown().state;
    const prepared = produce(shown, (draft) => {
      draft.players.p1.points = 7;
      draft.players.p2.points = 7;
      draft.players.p1.banishment.push(...draft.players.p1.mainDeck, ...draft.players.p1.trash);
      draft.players.p1.mainDeck = [];
      draft.players.p1.trash = [];
    });
    const state = passFocus(prepared, "p1").state;
    const { state: after, events } = passFocus(state, "p2");
    expect(after.status).toEqual({ kind: "finished", winner: "p2", reason: "victory" });
    expect(events.at(-1)).toEqual({ kind: "gameEnded", winner: "p2", reason: "victory" });
    expect(kinds(events)).not.toContain("showdownEnded");
  });

  it("only the player with Focus may pass it, and only with an empty chain", () => {
    let { state } = inShowdown();
    expect(rejection(() => passFocus(state, "p2")).code).toBe("no_focus");
    state = play(state, "p1", "t-action").state;
    expect(state.chain.items).toHaveLength(1);
    expect(rejection(() => passFocus(state, "p1")).code).toBe("chain_not_empty");
  });

  it("passFocus outside a Showdown is rejected", () => {
    expect(rejection(() => passFocus(start(), "p1")).code).toBe("no_focus");
  });

  it("p1 plays an Action with Focus; when the chain closes Focus goes to p2 (346), and two passes end it", () => {
    let { state } = inShowdown();
    state = play(state, "p1", "t-action").state;
    expect(turnState(state)).toEqual({ showdown: true, open: false });
    expect(state.chain.priority).toBe("p1");
    state = passPriority(state, "p1").state;
    expect(state.chain.priority).toBe("p2");
    const resolved = passPriority(state, "p2");
    state = resolved.state;
    expect(state.chain.items).toHaveLength(0);
    expect(state.showdown?.focus).toBe("p2");
    expect(state.showdown?.focusPasses).toEqual([]);
    expect(state.chain.priority).toBe("p2");
    expect(resolved.events).toContainEqual({
      kind: "focusPassed",
      battlefield: bf(state),
      from: "p1",
      to: "p2",
    });

    state = passFocus(state, "p2").state;
    expect(state.showdown?.focus).toBe("p1");
    state = passFocus(state, "p1").state;
    expect(state.showdown).toBeNull();
    expect(state.battlefields[0]!.controller).toBe("p1");
    expect(state.players.p1.points).toBe(1);
  });

  it("a play resets the pass sequence (347.2.a)", () => {
    let { state } = inShowdown();
    state = passFocus(state, "p1").state;
    expect(state.showdown?.focusPasses).toEqual(["p1"]);
    // p2 plays instead of passing.
    state = play(state, "p2", "t-action").state;
    expect(state.showdown?.focusPasses).toEqual([]);
    state = passPriority(state, "p2").state;
    state = passPriority(state, "p1").state;
    expect(state.showdown?.focus).toBe("p1");
    // p1's earlier pass does not count: p1 and p2 must both pass again.
    state = passFocus(state, "p1").state;
    expect(state.showdown).not.toBeNull();
    state = passFocus(state, "p2").state;
    expect(state.showdown).toBeNull();
  });

  it("after a Reaction from p2, Focus goes to the player after the one who had Focus when the chain opened", () => {
    let { state } = inShowdown();
    state = play(state, "p1", "t-action").state;
    state = passPriority(state, "p1").state;
    expect(state.chain.priority).toBe("p2");
    state = play(state, "p2", "t-reaction").state;
    expect(state.chain.items).toHaveLength(2);
    // Resolve the Reaction, then the Action.
    state = passPriority(state, "p2").state;
    state = passPriority(state, "p1").state;
    expect(state.chain.items).toHaveLength(1);
    expect(state.showdown?.focus).toBe("p1");
    state = passPriority(state, "p1").state;
    state = passPriority(state, "p2").state;
    expect(state.chain.items).toHaveLength(0);
    // Not opponentOf(p2), who played the last item: the next after p1.
    expect(state.showdown?.focus).toBe("p2");
    expect(state.chain.priority).toBe("p2");
  });

  /** An ability item of `type` added by an effect, with `origin`. */
  function addAbility(
    state: GameState,
    controller: Seat,
    type: string,
    origin?: "triggered" | "add",
  ): GameState {
    return effect(state, (draft) => {
      pushPending(draft, {
        kind: "ability",
        controller,
        payload: { type },
        ...(origin === undefined ? {} : { origin }),
      });
    }).state;
  }

  it.each(["triggered", "add"] as const)(
    "Focus does not pass when a %s ability opened the chain (346.1), nor does the pass sequence restart",
    (origin) => {
      let { state } = inShowdown();
      state = passFocus(state, "p1").state;
      expect(state.showdown?.focusPasses).toEqual(["p1"]);
      state = addAbility(state, "p1", "testTrigger", origin);
      expect(state.chain.items[0]!.origin).toBe(origin);
      expect(state.chain.openedBy).toBe(origin);
      expect(state.showdown?.focusPasses).toEqual(["p1"]);
      state = passPriority(state, "p1").state;
      state = passPriority(state, "p2").state;
      expect(state.chain.items).toHaveLength(0);
      expect(state.chain.openedBy).toBeUndefined();
      expect(state.showdown?.focus).toBe("p2");
      expect(state.chain.priority).toBe("p2");
      // p1's pass still counts: p2's pass ends the Showdown.
      state = passFocus(state, "p2").state;
      expect(state.showdown).toBeNull();
    },
  );

  it("Focus passes when a played item opened the chain, even if a trigger resolves last (346)", () => {
    let { state } = inShowdown();
    state = addAbility(state, "p1", "spawnTrigger");
    expect(state.chain.openedBy).toBeUndefined();
    state = passPriority(state, "p1").state;
    state = passPriority(state, "p2").state;
    // The spawned trigger is now the only item.
    expect(state.chain.items).toHaveLength(1);
    expect(state.chain.items[0]!.origin).toBe("triggered");
    state = passPriority(state, "p1").state;
    state = passPriority(state, "p2").state;
    expect(state.chain.items).toHaveLength(0);
    expect(state.showdown?.focus).toBe("p2");
  });
});

describe("Timing and actions during a Showdown (308.1.a, 343.1, 316.9)", () => {
  it("rejects a spell with no keyword", () => {
    const { state } = inShowdown();
    expect(rejection(() => play(state, "p1", "t-spell")).code).toBe("invalid_timing");
  });

  it("rejects a unit with no keyword", () => {
    const state = buildState({
      p1: { base: ["a-unit-1"], hand: ["a-unit-1"], runes: ["a-rune-fury", "a-rune-fury"] },
    });
    const unit = unitsInBase(state, "p1")[0]!;
    const shown = move(state, "p1", unit).state;
    expect(shown.showdown).not.toBeNull();
    const cardId = shown.players.p1.hand[0]!;
    expect(
      rejection(() =>
        act(shown, {
          type: "playCard",
          seat: "p1",
          cardId,
          payWith: [{ runeId: shown.players.p1.base.at(-1)!, ability: "exhaust" }],
        }),
      ).code,
    ).toBe("invalid_timing");
  });

  it("an Action needs Priority: the player without Focus cannot play it", () => {
    const { state } = inShowdown();
    expect(rejection(() => play(state, "p2", "t-action")).code).toBe("no_priority");
  });

  it("rejects endTurn during a Showdown", () => {
    const { state } = inShowdown();
    expect(rejection(() => act(state, { type: "endTurn", seat: "p1" })).code).toBe(
      "showdown_in_progress",
    );
  });

  it("rejects a standard move during a Showdown (144.1.c)", () => {
    const { state, unit } = inShowdown();
    const [other] = unitsInBase(state, "p1");
    for (const [unitIds, destination] of [
      [[unit], { kind: "base", seat: "p1" }],
      [[other!], { kind: "battlefield", id: bf(state, 1) }],
    ] as const) {
      const move: IntentInput = {
        type: "standardMove",
        seat: "p1",
        unitIds: [...unitIds],
        destination,
      };
      expect(rejection(() => act(state, move)).code).toBe("showdown_in_progress");
    }
  });

  it("rejects passPriority with an empty chain", () => {
    const { state } = inShowdown();
    expect(rejection(() => passPriority(state, "p1")).code).toBe("chain_empty");
  });
});

describe("Two staged Showdowns (323.11)", () => {
  it("the Turn Player chooses one; the other starts in the Cleanup after the first ends", () => {
    let state = start();
    const [u1, u2] = unitsInBase(state, "p1");
    const first = effect(state, (draft) => {
      placeUnit(draft, u1!, { kind: "battlefield", id: draft.battlefields[0]!.card });
      placeUnit(draft, u2!, { kind: "battlefield", id: draft.battlefields[1]!.card });
    });
    state = first.state;
    expect(state.showdown).toBeNull();
    expect(state.battlefields.map((b) => b.staged.showdown)).toEqual([true, true]);
    const decision = state.pendingDecision!;
    expect(decision.seat).toBe("p1");
    expect(decision.kind).toBe("chooseBattlefield");
    expect(decision.options).toEqual([bf(state, 0), bf(state, 1)]);
    expect(state.chain.priority).toBeNull();

    state = act(state, {
      type: "decide",
      seat: "p1",
      decisionId: decision.id,
      answer: bf(state, 1),
    }).state;
    expect(state.showdown?.battlefield).toBe(bf(state, 1));
    expect(state.battlefields[0]!.staged.showdown).toBe(true);
    expect(state.battlefields[1]!.staged.showdown).toBe(false);
    expect(state.chain.priority).toBe("p1");

    state = passFocus(state, "p1").state;
    const ended = passFocus(state, "p2");
    state = ended.state;
    expect(state.battlefields[1]!.controller).toBe("p1");
    expect(ended.events).toContainEqual({
      kind: "showdownEnded",
      battlefield: bf(state, 1),
      passedBy: "p2",
    });
    expect(ended.events).toContainEqual({
      kind: "showdownStarted",
      battlefield: bf(state, 0),
      focus: "p1",
    });
    expect(state.showdown?.battlefield).toBe(bf(state, 0));
    expect(state.pendingDecision).toBeNull();
    expect(state.players.p1.points).toBe(1);
  });

  it("starts a Combat, not a Non-Combat Showdown, where units of both players are (344.1, 344.2)", () => {
    const state0 = start();
    const p1Unit = unitsInBase(state0, "p1")[0]!;
    const p2Unit = unitsInBase(state0, "p2")[0]!;
    const { state } = effect(state0, (draft) => {
      placeUnit(draft, p1Unit, { kind: "battlefield", id: draft.battlefields[0]!.card });
      placeUnit(draft, p2Unit, { kind: "battlefield", id: draft.battlefields[0]!.card });
    });
    expect(state.battlefields[0]!.contestedBy).toBe("p1");
    expect(state.battlefields[0]!.staged).toEqual({ showdown: false, combat: false });
    // Step 9 skipped it; step 10 opened the Combat with a Combat Showdown (463.3).
    expect(state.showdown?.kind).toBe("combat");
    expect(state.pendingDecision).toBeNull();
    expect(state.chain.priority).toBe("p1");
  });

  it("does not start a Showdown at a battlefield with a Combat staged", () => {
    const steps: Record<string, CleanupStep> = CLEANUP_STEPS;
    steps.stageCombats = (draft) => {
      const target = draft.battlefields[0]!;
      if (target.staged.combat) return false;
      target.staged.combat = true;
      return true;
    };
    steps.startCombat = () => false;
    const { state } = inShowdown();
    expect(state.battlefields[0]!.staged).toEqual({ showdown: true, combat: true });
    expect(state.showdown).toBeNull();
  });
});

describe("Ending without establishing control (348.2.a, 190.3.b)", () => {
  it("p1's unit dies during the Showdown: no control and no Contested afterwards", () => {
    const shown = inShowdown();
    let state = effect(shown.state, (draft) => {
      draft.cards[shown.unit]!.damage = 10;
      markCleanup(draft, "statusChange");
    }).state;
    // Still Contested and in the Showdown (190.3.b, 190.4.b).
    expect(state.battlefields[0]!.units).toEqual([]);
    expect(state.showdown?.battlefield).toBe(bf(state));
    expect(state.battlefields[0]!.contestedBy).toBe("p1");
    expect(state.chain.priority).toBe("p1");

    state = passFocus(state, "p1").state;
    const ended = passFocus(state, "p2");
    state = ended.state;
    expect(state.showdown).toBeNull();
    expect(state.battlefields[0]!.controller).toBeNull();
    expect(state.battlefields[0]!.contestedBy).toBeNull();
    expect(state.battlefields[0]!.staged.showdown).toBe(false);
    expect(state.players.p1.points).toBe(0);
    expect(kinds(ended.events)).not.toContain("controlEstablished");
  });

  it("p1 already controlled the battlefield: no Conquer and no point", () => {
    const base = start();
    const unit = unitsInBase(base, "p1")[0]!;
    let state = effect(base, (draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== unit);
      const target = draft.battlefields[0]!;
      target.units.push(unit);
      target.controller = "p1";
      // Contested applied some other way (forged).
      target.contestedBy = "p1";
      markCleanup(draft, "statusChange");
    }).state;
    expect(state.showdown?.battlefield).toBe(bf(state));
    expect(state.showdown?.focus).toBe("p1");

    state = passFocus(state, "p1").state;
    const ended = passFocus(state, "p2");
    state = ended.state;
    expect(state.showdown).toBeNull();
    expect(state.battlefields[0]!.controller).toBe("p1");
    expect(state.battlefields[0]!.contestedBy).toBeNull();
    expect(state.players.p1.points).toBe(0);
    expect(state.scoredThisTurn.p1).toEqual([]);
    expect(kinds(ended.events)).not.toContain("scored");
    expect(kinds(ended.events)).not.toContain("controlEstablished");
  });
});

describe("Cleanup steps 4 and 8 respect the ongoing Showdown (190.4.b, 190.3.b.1)", () => {
  it("the controller with no units there keeps control during a Showdown, and loses it once it ends", () => {
    // Forged: p2 controls the battlefield of the ongoing Showdown with no units there.
    let state = effect(inShowdown().state, (draft) => {
      draft.battlefields[0]!.controller = "p2";
      markCleanup(draft, "statusChange");
    }).state;
    expect(state.showdown?.battlefield).toBe(bf(state));
    expect(state.battlefields[0]!.controller).toBe("p2");
    expect(state.battlefields[0]!.contestedBy).toBe("p1");

    state = passFocus(state, "p1").state;
    state = passFocus(state, "p2").state;
    expect(state.showdown).toBeNull();
    expect(state.battlefields[0]!.controller).toBe("p1");
    expect(state.players.p1.points).toBe(1);
  });
});

describe("legalIntents during a Showdown (308.1.a, 347)", () => {
  it("offers passFocus to the player with Focus, no endTurn and only Actions or Reactions", () => {
    const { state } = inShowdown();
    const p1 = legalIntents(state, "p1", DEFS);
    expect(p1).toContainEqual({ type: "passFocus", seat: "p1" });
    expect(p1.some((intent) => intent.type === "endTurn")).toBe(false);
    const played = p1.flatMap((intent) =>
      intent.type === "playCard" ? [state.cards[cardInstanceId(intent.cardId)]!.defId] : [],
    );
    expect(played.sort()).toEqual(["t-action", "t-reaction"]);
    expect(legalIntents(state, "p2", DEFS)).toEqual([{ type: "concede", seat: "p2" }]);
  });
});
