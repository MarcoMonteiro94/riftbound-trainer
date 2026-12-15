import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  assertConservation,
  cardInstanceId,
  changeController,
  ConservationError,
  moveUnits,
  runTasks,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type Location,
  type Seat,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

const id = cardInstanceId;

/** `makeState`'s battlefield (index 0) and a second one added here (index 1). */
const BF_A = id("c9");
const BF_B = id("c10");
const AT_A: Location = { kind: "battlefield", id: BF_A };
const AT_B: Location = { kind: "battlefield", id: BF_B };
/** p1's and p2's units in their Bases. */
const P1_UNIT = id("c5");
const P2_UNIT = id("c8");

function unit(cardId: string, owner: Seat, controller: Seat = owner) {
  return {
    id: id(cardId),
    defId: "unit",
    owner,
    controller,
    exhausted: false,
    damage: 0,
    damageBy: {},
    lastDamage: null,
  };
}

/** `makeState` with a second battlefield B (c10) and the instance counter past the ids used here. */
function twoBattlefields(): GameState {
  return produce(makeState(), (draft) => {
    draft.cards[BF_B] = { ...unit("c10", "p2"), defId: "battlefield" };
    draft.battlefields.push({
      card: BF_B,
      owner: "p2",
      controller: null,
      contestedBy: null,
      units: [],
      gear: [],
      facedown: null,
      staged: { showdown: false, combat: false },
    });
    draft.nextInstance = 100;
  });
}

/** Add a unit straight into a battlefield's units (a forged state). */
function forgeUnitAt(
  draft: Draft<GameState>,
  cardId: string,
  battlefield: number,
  owner: Seat,
  controller: Seat = owner,
): CardInstanceId {
  draft.cards[id(cardId)] = unit(cardId, owner, controller);
  draft.battlefields[battlefield]!.units.push(id(cardId));
  return id(cardId);
}

/** Run `fn` on a draft of `state`, then the queued Tasks; returns the next state and the events. */
function runOn(
  state: GameState,
  fn: (draft: Draft<GameState>, events: GameEvent[]) => void,
): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  const next = produce(state, (draft) => {
    fn(draft, events);
    events.push(...runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES }));
  });
  return { state: next, events };
}

function cleanups(events: readonly GameEvent[]) {
  return events.filter((e) => e.kind === "cleanup");
}

describe("moveUnits (447–455)", () => {
  it("moves units from a Base and a battlefield together, keeping ids and damage (124, 144.3, 452)", () => {
    const start = produce(twoBattlefields(), (draft) => {
      forgeUnitAt(draft, "c20", 0, "p1");
      draft.battlefields[0]!.controller = "p1";
      draft.cards[P1_UNIT]!.damage = 1;
      draft.cards[P1_UNIT]!.exhausted = true;
      draft.cards[id("c20")]!.damage = 2;
    });
    const { state, events } = runOn(start, (draft, ev) => {
      moveUnits(draft, [P1_UNIT, id("c20")], AT_B, { cause: "standard" }, ev);
    });

    expect(state.battlefields[1]!.units).toEqual([P1_UNIT, id("c20")]);
    expect(state.players.p1.base).not.toContain(P1_UNIT);
    expect(state.battlefields[0]!.units).toEqual([]);
    expect(state.cards[P1_UNIT]!.damage).toBe(1);
    expect(state.cards[P1_UNIT]!.exhausted).toBe(true);
    expect(state.cards[id("c20")]!.damage).toBe(2);
    expect(state.battlefields[1]!.contestedBy).toBe("p1");

    const moved = events.filter((e) => e.kind === "unitMoved");
    expect(moved).toEqual([
      { kind: "unitMoved", unit: P1_UNIT, from: { kind: "base", seat: "p1" }, to: AT_B, by: "p1" },
      { kind: "unitMoved", unit: id("c20"), from: AT_A, to: AT_B, by: "p1" },
    ]);
    const firstCleanup = cleanups(events)[0];
    expect(firstCleanup).toEqual({ kind: "cleanup", special: null, reasons: ["moveCompleted"] });
    expect(cleanups(events).filter((e) => e.reasons.includes("moveCompleted"))).toHaveLength(1);
    assertConservation(state);
  });

  it("does not apply Contested at a battlefield the mover already controls (452)", () => {
    const start = produce(twoBattlefields(), (draft) => {
      draft.battlefields[1]!.controller = "p1";
      forgeUnitAt(draft, "c20", 1, "p1");
    });
    const { state } = runOn(start, (draft, ev) => {
      moveUnits(draft, [P1_UNIT], AT_B, { cause: "standard" }, ev);
    });
    expect(state.battlefields[1]!.units).toContain(P1_UNIT);
    expect(state.battlefields[1]!.contestedBy).toBeNull();
    assertConservation(state);
  });

  it("does not change contestedBy at a battlefield already Contested by another player", () => {
    const start = produce(twoBattlefields(), (draft) => {
      forgeUnitAt(draft, "c20", 1, "p2");
      draft.battlefields[1]!.contestedBy = "p2";
    });
    const next = produce(start, (draft) => {
      moveUnits(draft, [P1_UNIT], AT_B, { cause: "effect" });
    });
    expect(next.battlefields[1]!.units).toContain(P1_UNIT);
    expect(next.battlefields[1]!.contestedBy).toBe("p2");
    assertConservation(next);
  });

  it("recalls instead when the destination has units of 2 other players (449.2.c, 451.2)", () => {
    const start = produce(twoBattlefields(), (draft) => {
      forgeUnitAt(draft, "c20", 1, "p2");
      // A forged third controller: only reachable with more than 2 players.
      forgeUnitAt(draft, "c21", 1, "p2", "p3" as Seat);
    });
    const events: GameEvent[] = [];
    const next = produce(start, (draft) => {
      moveUnits(draft, [P1_UNIT], AT_B, { cause: "standard" }, events);
    });
    expect(next.players.p1.base).toContain(P1_UNIT);
    expect(next.battlefields[1]!.units).not.toContain(P1_UNIT);
    expect(next.battlefields[1]!.contestedBy).toBeNull();
    expect(events.filter((e) => e.kind === "unitMoved")).toEqual([]);
    assertConservation(next);
  });

  it("recalls a unit at a battlefield to its Base when the destination is forbidden", () => {
    const start = produce(twoBattlefields(), (draft) => {
      forgeUnitAt(draft, "c20", 0, "p1");
      forgeUnitAt(draft, "c21", 1, "p2");
      forgeUnitAt(draft, "c22", 1, "p2", "p3" as Seat);
    });
    const events: GameEvent[] = [];
    const next = produce(start, (draft) => {
      moveUnits(draft, [id("c20")], AT_B, { cause: "standard" }, events);
    });
    expect(next.players.p1.base).toContain(id("c20"));
    expect(next.battlefields[0]!.units).toEqual([]);
    expect(events).toEqual([{ kind: "recalled", card: id("c20"), seat: "p1" }]);
    assertConservation(next);
  });

  it("reports a unit already in its Base as recalled when the destination is forbidden", () => {
    const start = produce(twoBattlefields(), (draft) => {
      forgeUnitAt(draft, "c20", 1, "p2");
      forgeUnitAt(draft, "c21", 1, "p2", "p3" as Seat);
    });
    let result: ReturnType<typeof moveUnits> | undefined;
    produce(start, (draft) => {
      result = moveUnits(draft, [P1_UNIT], AT_B, { cause: "standard" });
    });
    expect(result).toEqual({ moved: [], recalled: [P1_UNIT] });
  });

  it("applies Contested for an arriving unit whose controller does not control the battlefield, even if it is not the first (452)", () => {
    const start = produce(twoBattlefields(), (draft) => {
      draft.battlefields[1]!.controller = "p1";
      forgeUnitAt(draft, "c20", 1, "p1");
    });
    const next = produce(start, (draft) => {
      moveUnits(draft, [P1_UNIT, P2_UNIT], AT_B, { cause: "effect" });
    });
    expect(next.battlefields[1]!.units).toEqual([id("c20"), P1_UNIT, P2_UNIT]);
    expect(next.battlefields[1]!.contestedBy).toBe("p2");
    assertConservation(next);
  });

  it("moves a unit from a battlefield back to its Base; the Cleanup takes control away (323.5)", () => {
    const start = produce(twoBattlefields(), (draft) => {
      forgeUnitAt(draft, "c20", 0, "p1");
      draft.battlefields[0]!.controller = "p1";
    });
    const { state, events } = runOn(start, (draft, ev) => {
      moveUnits(draft, [id("c20")], { kind: "base", seat: "p1" }, { cause: "standard" }, ev);
    });
    expect(state.players.p1.base).toContain(id("c20"));
    expect(state.battlefields[0]!.controller).toBeNull();
    expect(state.battlefields[0]!.contestedBy).toBeNull();
    expect(events).toContainEqual({
      kind: "unitMoved",
      unit: id("c20"),
      from: AT_A,
      to: { kind: "base", seat: "p1" },
      by: "p1",
    });
    assertConservation(state);
  });

  it("recalls instead of moving into another player's Base (107.1.c, 449.2.c)", () => {
    const start = produce(twoBattlefields(), (draft) => {
      forgeUnitAt(draft, "c20", 0, "p1");
    });
    const next = produce(start, (draft) => {
      moveUnits(draft, [id("c20")], { kind: "base", seat: "p2" }, { cause: "effect" });
    });
    expect(next.players.p1.base).toContain(id("c20"));
    expect(next.players.p2.base).not.toContain(id("c20"));
    assertConservation(next);
  });

  it("rejects a card not on the board, an unknown battlefield and a unit already there", () => {
    const state = twoBattlefields();
    expect(() =>
      produce(state, (draft) => {
        moveUnits(draft, [id("c3")], AT_B, { cause: "standard" });
      }),
    ).toThrow(ConservationError);
    expect(() =>
      produce(state, (draft) => {
        moveUnits(draft, [P1_UNIT], { kind: "battlefield", id: id("nope") }, { cause: "standard" });
      }),
    ).toThrow(ConservationError);
    expect(() =>
      produce(state, (draft) => {
        moveUnits(draft, [P1_UNIT], { kind: "base", seat: "p1" }, { cause: "standard" });
      }),
    ).toThrow(ConservationError);
    expect(() =>
      produce(state, (draft) => {
        moveUnits(draft, [P1_UNIT, P1_UNIT], AT_B, { cause: "standard" });
      }),
    ).toThrow(ConservationError);
  });
});

describe("changeController (191, 190.3.a.2)", () => {
  it("the only unit of p2 at a battlefield p2 controls goes to p1: p2 loses control, p1 keeps Contested", () => {
    const start = produce(makeState(), (draft) => {
      forgeUnitAt(draft, "c20", 0, "p2");
      draft.battlefields[0]!.controller = "p2";
    });
    const events: GameEvent[] = [];
    const afterChange = produce(start, (draft) => {
      changeController(draft, id("c20"), "p1", events);
    });
    expect(afterChange.cards[id("c20")]!.controller).toBe("p1");
    expect(afterChange.battlefields[0]!.contestedBy).toBe("p1");
    expect(events).toEqual([{ kind: "controllerChanged", card: id("c20"), from: "p2", to: "p1" }]);
    expect(afterChange.pendingTasks).toEqual([
      { kind: "cleanup", special: null, reasons: ["statusChange"] },
    ]);

    const { state, events: cleanupEvents } = runOn(afterChange, () => {});
    expect(state.battlefields[0]!.controller).toBeNull();
    expect(cleanupEvents).toContainEqual({
      kind: "battlefieldControlLost",
      battlefield: BF_A,
      seat: "p2",
    });
    expect(state.battlefields[0]!.contestedBy).toBe("p1");
    assertConservation(state);
  });

  it("with another unit of p2 there, p2 keeps control and the battlefield is Contested by p1", () => {
    const start = produce(makeState(), (draft) => {
      forgeUnitAt(draft, "c20", 0, "p2");
      forgeUnitAt(draft, "c21", 0, "p2");
      draft.battlefields[0]!.controller = "p2";
    });
    const { state } = runOn(start, (draft, ev) => {
      changeController(draft, id("c20"), "p1", ev);
    });
    expect(state.battlefields[0]!.controller).toBe("p2");
    expect(state.battlefields[0]!.contestedBy).toBe("p1");
    assertConservation(state);
  });

  it("a unit in p2's Base given to p1 is recalled to p1's Base by the Cleanup (323.6)", () => {
    const { state, events } = runOn(makeState(), (draft, ev) => {
      changeController(draft, P2_UNIT, "p1", ev);
    });
    expect(state.players.p1.base).toContain(P2_UNIT);
    expect(state.players.p2.base).not.toContain(P2_UNIT);
    expect(state.cards[P2_UNIT]!.controller).toBe("p1");
    expect(state.cards[P2_UNIT]!.owner).toBe("p2");
    expect(events).toContainEqual({ kind: "recalled", card: P2_UNIT, seat: "p1" });
    assertConservation(state);
  });

  it("does nothing when the seat already controls the unit", () => {
    const events: GameEvent[] = [];
    const next = produce(makeState(), (draft) => {
      changeController(draft, P1_UNIT, "p1", events);
    });
    expect(events).toEqual([]);
    expect(next.pendingTasks).toEqual([]);
  });

  it("gear at a battlefield changes controller without Contested and is recalled (323.6)", () => {
    const start = produce(makeState(), (draft) => {
      draft.cards[id("c20")] = unit("c20", "p2");
      draft.battlefields[0]!.gear.push(id("c20"));
    });
    const afterChange = produce(start, (draft) => {
      changeController(draft, id("c20"), "p1");
    });
    expect(afterChange.battlefields[0]!.contestedBy).toBeNull();
    const { state } = runOn(afterChange, () => {});
    expect(state.players.p1.base).toContain(id("c20"));
    assertConservation(state);
  });

  it("rejects a card that is not on the board", () => {
    expect(() =>
      produce(makeState(), (draft) => {
        changeController(draft, id("c3"), "p2");
      }),
    ).toThrow(ConservationError);
  });
});
