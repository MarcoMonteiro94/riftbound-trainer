import { describe, expect, it } from "vitest";
import {
  applyIntent,
  checkIntent,
  createGame,
  hashState,
  legalIntents,
  replay,
  type GameConfigInput,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_DEFS, duelConfig } from "../engine/fixtures/decks";

const interactive = (seed: number, extra: Partial<GameConfigInput> = {}): GameConfigInput => ({
  ...duelConfig(seed),
  setup: "interactive",
  ...extra,
});

const apply = (state: GameState, intent: IntentInput) => applyIntent(state, intent, DECK_DEFS);

function pickBoth(state: GameState, a = 0, b = 0) {
  const first = apply(state, { type: "chooseBattlefield", seat: "p1", index: a });
  const second = apply(first.state, { type: "chooseBattlefield", seat: "p2", index: b });
  return { state: second.state, events: [...first.events, ...second.events] };
}

describe("series setup options (#1487)", () => {
  it("offers only the battlefields the series has not used (488.5)", () => {
    const state = createGame(
      interactive(7, { removedBattlefields: { p1: ["a-bf-2"], p2: ["b-bf-1", "b-bf-3"] } }),
      DECK_DEFS,
    );
    expect(state.setup!.options.p1).toEqual(["a-bf-1", "a-bf-3"]);
    expect(state.setup!.options.p2).toEqual(["b-bf-2"]);
    expect(
      legalIntents(state, "p1", DECK_DEFS).filter((i) => i.type === "chooseBattlefield"),
    ).toHaveLength(2);
    expect(
      checkIntent(state, { type: "chooseBattlefield", seat: "p2", index: 1 }, DECK_DEFS).ok,
    ).toBe(false);
    const { state: next } = pickBoth(state, 1, 0);
    expect(next.battlefields.map((bf) => next.cards[bf.card]!.defId)).toEqual(["a-bf-3", "b-bf-2"]);
  });

  it("never draws a removed battlefield in the auto setup", () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const state = createGame(
        { ...duelConfig(seed), removedBattlefields: { p1: ["a-bf-1", "a-bf-2"] } },
        DECK_DEFS,
      );
      expect(state.cards[state.battlefields[0]!.card]!.defId).toBe("a-bf-3");
    }
  });

  it("refuses a config that leaves a seat with no battlefield", () => {
    expect(() =>
      createGame(
        interactive(7, { removedBattlefields: { p1: ["a-bf-1", "a-bf-2", "a-bf-3"] } }),
        DECK_DEFS,
      ),
    ).toThrow(/battlefield/i);
  });

  it("gives the turn order choice to the named seat instead of the coin toss", () => {
    for (const chooser of ["p1", "p2"] as const satisfies readonly Seat[]) {
      const config = interactive(7, { turnOrderChooser: chooser });
      const { state, events } = pickBoth(createGame(config, DECK_DEFS));
      expect(state.turn.phase).toBe("turnOrder");
      expect(state.setup!.coinWinner).toBe(chooser);
      // Stays in the view so the table can say there was no toss (#1488).
      expect(state.setup!.turnOrderChooser).toBe(chooser);
      expect(events.at(-1)).toEqual({ kind: "coinToss", winner: chooser, previousLoser: true });
      const chosen = apply(state, { type: "chooseTurnOrder", seat: chooser, order: "second" });
      expect(chosen.state.turn.firstPlayer).toBe(chooser === "p1" ? "p2" : "p1");
    }
  });

  it("replays a series game to the same state", () => {
    const config = interactive(11, {
      removedBattlefields: { p1: ["a-bf-1"], p2: ["b-bf-2"] },
      turnOrderChooser: "p2",
    });
    const intents: IntentInput[] = [
      { type: "chooseBattlefield", seat: "p1", index: 0 },
      { type: "chooseBattlefield", seat: "p2", index: 1 },
      { type: "chooseTurnOrder", seat: "p2", order: "first" },
    ];
    let state = createGame(config, DECK_DEFS);
    for (const intent of intents) state = apply(state, intent).state;
    expect(hashState(replay(config, intents, DECK_DEFS).state)).toBe(hashState(state));
  });

  it("leaves a single game without the new fields exactly as before", () => {
    const state = createGame(interactive(7), DECK_DEFS);
    expect(state.setup).toEqual({
      options: {
        p1: ["a-bf-1", "a-bf-2", "a-bf-3"],
        p2: ["b-bf-1", "b-bf-2", "b-bf-3"],
      },
      picks: { p1: null, p2: null },
      picked: { p1: false, p2: false },
      coinWinner: null,
    });
    const { events } = pickBoth(state);
    expect(events.at(-1)).not.toHaveProperty("previousLoser");
  });
});
