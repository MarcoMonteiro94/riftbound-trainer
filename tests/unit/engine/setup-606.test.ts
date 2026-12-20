import { describe, expect, it } from "vitest";
import {
  applyIntent,
  checkIntent,
  createGame,
  legalIntents,
  projectState,
  replay,
  assertConservation,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_DEFS, duelConfig } from "../engine/fixtures/decks";

const interactive = (seed: number) => ({ ...duelConfig(seed), setup: "interactive" as const });
const apply = (state: GameState, intent: IntentInput) => applyIntent(state, intent, DECK_DEFS);

function pickBoth(state: GameState, a = 0, b = 1) {
  const first = apply(state, { type: "chooseBattlefield", seat: "p1", index: a });
  const second = apply(first.state, { type: "chooseBattlefield", seat: "p2", index: b });
  return { state: second.state, events: [...first.events, ...second.events] };
}

describe("interactive setup (#606)", () => {
  it("opens at the battlefield step with no battlefields, no hands and no First Player yet", () => {
    const state = createGame(interactive(7), DECK_DEFS);
    expect(state.turn.phase).toBe("battlefield");
    expect(state.status.kind).toBe("setup");
    expect(state.battlefields).toEqual([]);
    expect(state.players.p1.hand).toEqual([]);
    expect(state.players.p2.hand).toEqual([]);
    expect(state.turn.mulliganPending).toEqual({ p1: false, p2: false });
    assertConservation(state);
  });

  it("keeps the auto setup as the default", () => {
    const state = createGame(duelConfig(7), DECK_DEFS);
    expect(state.turn.phase).toBe("mulligan");
    expect(state.battlefields).toHaveLength(2);
    expect(state.setup).toBeUndefined();
  });

  it("offers each seat its three battlefields, and nothing else but concede", () => {
    const state = createGame(interactive(7), DECK_DEFS);
    for (const seat of ["p1", "p2"] as const) {
      const legal = legalIntents(state, seat, DECK_DEFS);
      expect(legal.filter((i) => i.type === "chooseBattlefield")).toHaveLength(3);
      expect(legal.filter((i) => i.type !== "chooseBattlefield").map((i) => i.type)).toEqual([
        "concede",
      ]);
    }
  });

  it("hides a pick until both seats chose (487.4)", () => {
    const state = createGame(interactive(7), DECK_DEFS);
    const afterP1 = apply(state, { type: "chooseBattlefield", seat: "p1", index: 2 });
    expect(afterP1.events).toEqual([{ kind: "battlefieldChosen", seat: "p1" }]);
    expect(afterP1.state.turn.phase).toBe("battlefield");
    expect(afterP1.state.battlefields).toEqual([]);
    expect(legalIntents(afterP1.state, "p1", DECK_DEFS).map((i) => i.type)).toEqual(["concede"]);

    const seenByP2 = projectState(afterP1.state, "p2");
    expect(seenByP2.setup!.picked).toEqual({ p1: true, p2: false });
    expect(seenByP2.setup!.picks.p1).toBeNull();
    expect(seenByP2.setup!.options.p1).toEqual([]);
    expect(seenByP2.setup!.options.p2).toEqual(["b-bf-1", "b-bf-2", "b-bf-3"]);
    expect(JSON.stringify(seenByP2)).not.toContain("a-bf-3");
    const seenByP1 = projectState(afterP1.state, "p1");
    expect(seenByP1.setup!.picks.p1).toBe(2);
    expect(seenByP1.setup!.options.p2).toEqual([]);
  });

  it("reveals both battlefields together and tosses the coin once both chose", () => {
    const state = createGame(interactive(7), DECK_DEFS);
    const { state: next, events } = pickBoth(state, 2, 0);
    expect(next.turn.phase).toBe("turnOrder");
    expect(next.battlefields.map((bf) => [bf.owner, next.cards[bf.card]!.defId])).toEqual([
      ["p1", "a-bf-3"],
      ["p2", "b-bf-1"],
    ]);
    expect(events.map((e) => e.kind)).toEqual([
      "battlefieldChosen",
      "battlefieldChosen",
      "battlefieldsRevealed",
      "coinToss",
    ]);
    expect(next.setup!.coinWinner).toBe(
      (events.find((e) => e.kind === "coinToss") as { winner: Seat }).winner,
    );
    // The opening hands wait for the turn order (116).
    expect(next.players.p1.hand).toEqual([]);
    assertConservation(next);
  });

  it("rejects picking twice, a bad index and a pick out of phase", () => {
    const state = createGame(interactive(7), DECK_DEFS);
    const once = apply(state, { type: "chooseBattlefield", seat: "p1", index: 0 }).state;
    const again = checkIntent(once, { type: "chooseBattlefield", seat: "p1", index: 1 }, DECK_DEFS);
    expect(again.ok).toBe(false);
    expect(
      checkIntent(state, { type: "chooseBattlefield", seat: "p2", index: 3 }, DECK_DEFS).ok,
    ).toBe(false);
    expect(
      checkIntent(state, { type: "chooseTurnOrder", seat: "p1", order: "first" }, DECK_DEFS).ok,
    ).toBe(false);
    expect(checkIntent(state, { type: "mulligan", seat: "p1", cardIds: [] }, DECK_DEFS).ok).toBe(
      false,
    );
    const { state: tossed } = pickBoth(state);
    expect(
      checkIntent(tossed, { type: "chooseBattlefield", seat: "p1", index: 0 }, DECK_DEFS).ok,
    ).toBe(false);
  });

  it("makes the coin toss deterministic by seed", () => {
    const winnerOf = (seed: number) =>
      pickBoth(createGame(interactive(seed), DECK_DEFS)).state.setup!.coinWinner;
    expect(winnerOf(11)).toBe(winnerOf(11));
    const winners = new Set(Array.from({ length: 24 }, (_, seed) => winnerOf(seed)));
    expect(winners).toEqual(new Set(["p1", "p2"]));
  });

  it("lets only the winner choose the turn order, and nobody else", () => {
    const { state } = pickBoth(createGame(interactive(3), DECK_DEFS));
    const winner = state.setup!.coinWinner!;
    const loser: Seat = winner === "p1" ? "p2" : "p1";
    expect(
      legalIntents(state, winner, DECK_DEFS).filter((i) => i.type === "chooseTurnOrder"),
    ).toEqual([
      { type: "chooseTurnOrder", seat: winner, order: "first" },
      { type: "chooseTurnOrder", seat: winner, order: "second" },
    ]);
    expect(legalIntents(state, loser, DECK_DEFS).map((i) => i.type)).toEqual(["concede"]);
    expect(
      checkIntent(state, { type: "chooseTurnOrder", seat: loser, order: "first" }, DECK_DEFS).ok,
    ).toBe(false);
  });

  it.each(["first", "second"] as const)(
    "the winner chooses to go %s: First Player set, hands drawn, both mulligans open",
    (order) => {
      const { state } = pickBoth(createGame(interactive(5), DECK_DEFS));
      const winner = state.setup!.coinWinner!;
      const loser: Seat = winner === "p1" ? "p2" : "p1";
      const result = apply(state, { type: "chooseTurnOrder", seat: winner, order });
      const first = order === "first" ? winner : loser;
      expect(result.events).toEqual([
        { kind: "turnOrderChosen", seat: winner, order, firstPlayer: first },
      ]);
      const next = result.state;
      expect(next.turn.firstPlayer).toBe(first);
      expect(next.turn.turnPlayer).toBe(first);
      expect(next.turn.phase).toBe("mulligan");
      expect(next.turn.mulliganPending).toEqual({ p1: true, p2: true });
      expect(next.setup).toBeUndefined();
      expect(next.players.p1.hand).toHaveLength(4);
      expect(next.players.p2.hand).toHaveLength(4);
      assertConservation(next);

      // The mulligan and the start then run as before; the First Player opens turn 1.
      const kept = apply(next, { type: "mulligan", seat: first, cardIds: [] }).state;
      const both = apply(kept, {
        type: "mulligan",
        seat: loser === first ? winner : loser,
        cardIds: [],
      }).state;
      expect(both.turn.phase).toBe("ready");
      const started = apply(both, { type: "startGame", seat: first }).state;
      expect(started.status.kind).toBe("playing");
      expect(started.turn.turnPlayer).toBe(first);
    },
  );

  it("replays to the same state from the config and the intent log", () => {
    const config = interactive(21);
    const first = pickBoth(createGame(config, DECK_DEFS), 1, 2).state;
    const winner = first.setup!.coinWinner!;
    const log: IntentInput[] = [
      { type: "chooseBattlefield", seat: "p1", index: 1 },
      { type: "chooseBattlefield", seat: "p2", index: 2 },
      { type: "chooseTurnOrder", seat: winner, order: "second" },
    ];
    const a = replay(config, log, DECK_DEFS);
    const b = replay(config, log, DECK_DEFS);
    expect(a.state).toEqual(b.state);
    expect(a.events).toEqual(b.events);
    expect(a.state.turn.firstPlayer).toBe(winner === "p1" ? "p2" : "p1");
  });

  it("does not leak the coin toss or the other seat's pick through the rng", () => {
    const state = createGame(interactive(9), DECK_DEFS);
    const view = projectState(state, "p1");
    expect(view.rng).toEqual({ state: 0 });
    expect(view.setup!.coinWinner).toBeNull();
  });
});

describe("interactive setup with a fixed First Player (#601 + #606)", () => {
  it("still picks battlefields but skips the toss and the turn-order choice", () => {
    for (const first of ["p1", "p2"] as const) {
      const state = createGame({ ...interactive(7), firstPlayer: first }, DECK_DEFS);
      const { state: after, events } = pickBoth(state);
      expect(events.map((e) => e.kind)).not.toContain("coinToss");
      expect(events.map((e) => e.kind)).not.toContain("turnOrderChosen");
      expect(after.turn.phase).toBe("mulligan");
      expect(after.turn.firstPlayer).toBe(first);
      expect(after.turn.mulliganPending).toEqual({ p1: true, p2: true });
      expect(after.setup).toBeUndefined();
      expect(after.battlefields).toHaveLength(2);
      expect(after.players.p1.hand).toHaveLength(4);
      assertConservation(after);
    }
  });
});

describe("bots in the interactive setup (#606)", () => {
  it("decide their own battlefield, turn order and mulligan, then play on", async () => {
    const { createBot, playMatch } = await import("@/lib/sim/ai");
    const config = interactive(4);
    const bots = { p1: createBot("normal", 1), p2: createBot("facil", 2) };
    const result = playMatch(config, DECK_DEFS, bots, { maxSteps: 40 });
    const types = result.log.map((i) => i.type);
    expect(types.slice(0, 2)).toEqual(["chooseBattlefield", "chooseBattlefield"]);
    expect(types[2]).toBe("chooseTurnOrder");
    expect(result.state.battlefields).toHaveLength(2);
    const again = playMatch(config, DECK_DEFS, bots, { maxSteps: 40 });
    expect(again.log).toEqual(result.log);
  });
});
