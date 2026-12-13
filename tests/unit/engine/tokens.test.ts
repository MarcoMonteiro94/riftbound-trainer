import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import {
  ConservationError,
  DEFAULT_RULES,
  assertConservation,
  cardInstanceId,
  moveCard,
  placeUnit,
  runSteps,
  type ExecutorFrame,
  type Step,
  type GameEvent,
  type GameState,
  type ZoneRef,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

const TOKEN = cardInstanceId("c5"); // p1's unit in the Base
const BATTLEFIELD = cardInstanceId("c9");

function tokenState(): GameState {
  return produce(makeState(), (draft) => {
    draft.cards[TOKEN]!.token = true;
  });
}

function moveOut(to: ZoneRef) {
  const events: GameEvent[] = [];
  const state = produce(tokenState(), (draft: Draft<GameState>) => {
    moveCard(draft, TOKEN, to, { events });
  });
  return { state, events };
}

describe("a token leaving the board (186.1)", () => {
  const exits: [string, ZoneRef][] = [
    ["the Trash", { zone: "trash", seat: "p1" }],
    ["the hand", { zone: "hand", seat: "p1" }],
    ["the Banishment", { zone: "banishment", seat: "p1" }],
    ["the bottom of the Main Deck", { zone: "mainDeck", seat: "p1", position: "bottom" }],
  ];

  it.each(exits)("ceases to exist after it arrives in %s", (_name, to) => {
    const { state, events } = moveOut(to);
    expect(Object.values(state.cards).some((card) => card.token)).toBe(false);
    for (const seat of ["p1", "p2"] as const) {
      const zones = state.players[seat];
      for (const zone of ["trash", "hand", "banishment", "mainDeck", "base"] as const) {
        expect(zones[zone].every((id) => id in state.cards)).toBe(true);
      }
    }
    const ceased = events.filter(({ kind }) => kind === "tokenCeasedToExist");
    expect(ceased).toEqual([
      expect.objectContaining({ kind: "tokenCeasedToExist", seat: "p1", defId: "unit" }),
    ]);
    assertConservation(state);
  });

  it("stays on the board while it moves between locations", () => {
    const state = produce(tokenState(), (draft) => {
      placeUnit(draft, TOKEN, { kind: "battlefield", id: BATTLEFIELD });
    });
    expect(state.cards[TOKEN]?.token).toBe(true);
    assertConservation(state);
  });

  it("is not a card: a token left in a non-board zone breaks conservation", () => {
    const broken = produce(tokenState(), (draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== TOKEN);
      draft.players.p1.trash.push(TOKEN);
    });
    expect(() => assertConservation(broken)).toThrow(ConservationError);
  });
});

describe("where a token goes", () => {
  const frame: ExecutorFrame = {
    source: TOKEN,
    controller: "p1",
    bindings: {},
    targets: {},
    modes: [],
  };
  const run = (state: GameState, step: unknown) =>
    produce(state, (draft) => {
      runSteps(draft, frame, [step as Step], {
        defs: { ...DEFS, ...TOKEN_DEFINITIONS },
        rules: DEFAULT_RULES,
        events: [],
      });
    });

  it("'here' is the Location of the source: its battlefield, and Contested is applied", () => {
    const atBattlefield = produce(makeState(), (draft) => {
      placeUnit(draft, TOKEN, { kind: "battlefield", id: BATTLEFIELD });
      draft.battlefields[0]!.contestedBy = null;
      draft.battlefields[0]!.controller = null;
    });
    const state = run(atBattlefield, {
      kind: "createToken",
      token: "Mech",
      count: 1,
      location: "here",
    });
    const units = state.battlefields[0]!.units;
    expect(units).toHaveLength(2);
    expect(state.cards[units[1]!]).toMatchObject({ defId: "token:Mech", controller: "p1" });
    expect(state.battlefields[0]!.contestedBy).toBe("p1");
    assertConservation(state);
  });

  it("'here' is the Base when the source is in the Base", () => {
    const state = run(makeState(), {
      kind: "createToken",
      token: "Recruit",
      count: 2,
      location: "here",
    });
    expect(state.players.p1.base).toHaveLength(3);
  });

  it("does nothing when the source is gone", () => {
    const gone = produce(makeState(), (draft) => {
      moveCard(draft, TOKEN, { zone: "trash", seat: "p1" });
    });
    const state = run(gone, { kind: "createToken", token: "Recruit", count: 1, location: "here" });
    expect(state.players.p1.base).toEqual(gone.players.p1.base);
  });
});
