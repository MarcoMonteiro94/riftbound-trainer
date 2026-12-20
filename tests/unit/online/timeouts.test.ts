import { describe, expect, it } from "vitest";
import { starterMatchSetup } from "@/lib/sim/cards";
import {
  applyIntent,
  createGame,
  legalIntents,
  replay,
  type CardDefinitionMap,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { SCENARIOS, type ScenarioId } from "@/lib/sim/client/scenarios";
import { DECK_DEFS, duelConfig } from "@/lib/sim/client/fixtures/decks";
import { MatchSession, chooseTimeoutIntent } from "@/lib/sim/online";

function scenarioState(id: ScenarioId): {
  readonly state: GameState;
  readonly defs: CardDefinitionMap;
} {
  const scenario = SCENARIOS[id];
  return {
    state: replay(scenario.config, scenario.intents, scenario.defs).state,
    defs: scenario.defs,
  };
}

function otherSeat(seat: Seat): Seat {
  return seat === "p1" ? "p2" : "p1";
}

describe("chooseTimeoutIntent", () => {
  it("returns null when the match is finished", () => {
    const { state, defs } = scenarioState("main-phase");
    const finished = applyIntent(state, { type: "concede", seat: "p2" }, defs).state;
    expect(finished.status.kind).toBe("finished");
    expect(chooseTimeoutIntent(finished, "p1", defs)).toBeNull();
    expect(chooseTimeoutIntent(finished, "p2", defs)).toBeNull();
  });

  const SCENARIO_SAMPLE: readonly ScenarioId[] = [
    "opening",
    "main-phase",
    "spell-on-chain",
    "chain-stack",
    "showdown",
    "decision-yes-no",
    "decision-choose-objects",
    "decision-look-top",
    "decision-choose-mode",
    "decision-distribute",
  ];

  it("always returns a legal non-concede intent, or null when only concede is legal", () => {
    for (const id of SCENARIO_SAMPLE) {
      const { state, defs } = scenarioState(id);
      for (const seat of ["p1", "p2"] as const) {
        const legal = legalIntents(state, seat, defs);
        const timeout = chooseTimeoutIntent(state, seat, defs);
        expect(chooseTimeoutIntent(state, seat, defs)).toEqual(timeout);
        if (timeout === null) {
          expect(legal.filter((intent) => intent.type !== "concede")).toEqual([]);
        } else {
          expect(timeout.type).not.toBe("concede");
          expect(legal).toContainEqual(timeout);
        }
      }
    }
  });

  it("picks the battlefield, turn order, empty mulligan, start and endTurn in order", () => {
    const interactive = { ...duelConfig(7), setup: "interactive" as const };
    let state = createGame(interactive, DECK_DEFS);
    expect(chooseTimeoutIntent(state, "p1", DECK_DEFS)).toEqual({
      type: "chooseBattlefield",
      seat: "p1",
      index: 0,
    });
    expect(chooseTimeoutIntent(state, "p2", DECK_DEFS)).toEqual({
      type: "chooseBattlefield",
      seat: "p2",
      index: 0,
    });
    state = applyIntent(
      state,
      { type: "chooseBattlefield", seat: "p1", index: 2 },
      DECK_DEFS,
    ).state;
    expect(chooseTimeoutIntent(state, "p1", DECK_DEFS)).toBeNull();
    state = applyIntent(
      state,
      { type: "chooseBattlefield", seat: "p2", index: 1 },
      DECK_DEFS,
    ).state;
    expect(state.turn.phase).toBe("turnOrder");
    const coinWinner = state.setup!.coinWinner!;
    expect(chooseTimeoutIntent(state, coinWinner, DECK_DEFS)).toEqual({
      type: "chooseTurnOrder",
      seat: coinWinner,
      order: "first",
    });
    expect(chooseTimeoutIntent(state, otherSeat(coinWinner), DECK_DEFS)).toBeNull();
    state = applyIntent(
      state,
      { type: "chooseTurnOrder", seat: coinWinner, order: "first" },
      DECK_DEFS,
    ).state;
    expect(state.turn.phase).toBe("mulligan");
    // #1030: both seats are pending at the same time and each times out on its own.
    expect(state.turn.mulliganPending).toEqual({ p1: true, p2: true });
    expect(chooseTimeoutIntent(state, "p1", DECK_DEFS)).toEqual({
      type: "mulligan",
      seat: "p1",
      cardIds: [],
    });
    expect(chooseTimeoutIntent(state, "p2", DECK_DEFS)).toEqual({
      type: "mulligan",
      seat: "p2",
      cardIds: [],
    });
    state = applyIntent(state, { type: "mulligan", seat: "p1", cardIds: [] }, DECK_DEFS).state;
    expect(state.turn.phase).toBe("mulligan");
    expect(state.turn.mulliganPending).toEqual({ p1: false, p2: true });
    expect(chooseTimeoutIntent(state, "p1", DECK_DEFS)).toBeNull();
    expect(chooseTimeoutIntent(state, "p2", DECK_DEFS)).toEqual({
      type: "mulligan",
      seat: "p2",
      cardIds: [],
    });
    state = applyIntent(state, { type: "mulligan", seat: "p2", cardIds: [] }, DECK_DEFS).state;
    expect(state.turn.phase).toBe("ready");
    const firstPlayer = state.turn.firstPlayer!;
    expect(chooseTimeoutIntent(state, firstPlayer, DECK_DEFS)).toEqual({
      type: "startGame",
      seat: firstPlayer,
    });
    expect(chooseTimeoutIntent(state, otherSeat(firstPlayer), DECK_DEFS)).toBeNull();
    state = applyIntent(state, { type: "startGame", seat: firstPlayer }, DECK_DEFS).state;
    expect(state.turn.phase).toBe("main");
    const turnPlayer = state.turn.turnPlayer;
    expect(chooseTimeoutIntent(state, turnPlayer, DECK_DEFS)).toEqual({
      type: "endTurn",
      seat: turnPlayer,
    });
  });

  it("passes priority on the chain and focus in a showdown before anything else", () => {
    const chain = scenarioState("spell-on-chain");
    expect(chain.state.chain.items.length).toBeGreaterThan(0);
    expect(chain.state.chain.priority).not.toBeNull();
    const prioritySeat = chain.state.chain.priority!;
    const passPriority: IntentInput = { type: "passPriority", seat: prioritySeat };
    expect(chooseTimeoutIntent(chain.state, prioritySeat, chain.defs)).toEqual(passPriority);
    expect(legalIntents(chain.state, prioritySeat, chain.defs)).toContainEqual(passPriority);
    expect(chooseTimeoutIntent(chain.state, otherSeat(prioritySeat), chain.defs)).toBeNull();

    const showdown = scenarioState("showdown");
    expect(showdown.state.showdown).not.toBeNull();
    const passFocus = (["p1", "p2"] as const)
      .flatMap((seat) => legalIntents(showdown.state, seat, showdown.defs))
      .find((intent) => intent.type === "passFocus");
    expect(passFocus).toBeDefined();
    expect(chooseTimeoutIntent(showdown.state, passFocus!.seat, showdown.defs)).toEqual(passFocus);
  });

  it("answers a pending decision with the first legal candidate", () => {
    for (const id of ["decision-yes-no", "decision-choose-objects", "decision-look-top"] as const) {
      const { state, defs } = scenarioState(id);
      expect(state.pendingDecision).not.toBeNull();
      const decider = state.pendingDecision!.seat;
      const legal = legalIntents(state, decider, defs);
      const firstDecide = legal.find((intent) => intent.type === "decide");
      expect(firstDecide).toBeDefined();
      expect(chooseTimeoutIntent(state, decider, defs)).toEqual(firstDecide);
      expect(chooseTimeoutIntent(state, otherSeat(decider), defs)).toBeNull();
    }
  });

  it("drives a real interactive match with legal timeout intents", () => {
    const setup = starterMatchSetup(1);
    const session = MatchSession.fromConfig(
      { ...setup.config, setup: "interactive" },
      setup.defs,
      undefined,
      { rules: setup.rules },
    );
    let moved = 0;
    for (let step = 0; step < 30; step++) {
      if (session.state.status.kind === "finished") break;
      const choices = (["p1", "p2"] as const).map((seat) => ({
        seat,
        intent: chooseTimeoutIntent(session.state, seat, setup.defs, setup.rules),
      }));
      for (const { seat, intent } of choices) {
        const legal = legalIntents(session.state, seat, setup.defs, setup.rules);
        if (intent === null) {
          expect(legal.filter((candidate) => candidate.type !== "concede")).toEqual([]);
        } else {
          expect(intent.type).not.toBe("concede");
          expect(legal).toContainEqual(intent);
        }
      }
      const next = choices.find(({ intent }) => intent !== null && intent.type !== "concede");
      if (next === undefined || next.intent === null) break;
      const result = session.apply(next.seat, {
        intentId: `timeout-${step}`,
        expectedSeq: session.state.seq,
        intent: next.intent,
      });
      expect(result.ok).toBe(true);
      moved += 1;
    }
    expect(moved).toBeGreaterThan(4);
  });
});
