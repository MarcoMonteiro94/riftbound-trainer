import { describe, expect, it } from "vitest";
import { cardInstanceId, projectState, type IntentInput, type Location } from "@/lib/sim/engine";
import {
  assignmentProblem,
  buildTableView,
  combatAssignmentOf,
  createScenarioController,
  groupMoveDestinations,
  moveIntentFor,
  movableUnits,
  showdownSummary,
} from "@/lib/sim/client";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";

const bf1 = cardInstanceId("bf-1");
const bf2 = cardInstanceId("bf-2");
const move = (unitIds: string[], destination: Location) =>
  ({ type: "standardMove", seat: "p1", unitIds, destination }) as const;

const INTENTS: IntentInput[] = [
  { type: "endTurn", seat: "p1" },
  move(["a"], { kind: "battlefield", id: bf1 }),
  move(["a"], { kind: "battlefield", id: bf2 }),
  move(["b"], { kind: "battlefield", id: bf1 }),
  move(["c"], { kind: "base", seat: "p1" }),
  move(["c"], { kind: "battlefield", id: bf1 }),
  move(["a", "b"], { kind: "battlefield", id: bf1 }),
];

describe("group moves from the legal intents", () => {
  it("a destination is legal for a group when every unit may move there", () => {
    expect(groupMoveDestinations(INTENTS, [])).toEqual([]);
    expect(groupMoveDestinations(INTENTS, [cardInstanceId("a")])).toEqual([
      { kind: "battlefield", id: bf1 },
      { kind: "battlefield", id: bf2 },
    ]);
    expect(groupMoveDestinations(INTENTS, ["a", "b"].map(cardInstanceId))).toEqual([
      { kind: "battlefield", id: bf1 },
    ]);
    expect(groupMoveDestinations(INTENTS, ["a", "b", "c"].map(cardInstanceId))).toEqual([
      { kind: "battlefield", id: bf1 },
    ]);
    expect(groupMoveDestinations(INTENTS, ["a", "z"].map(cardInstanceId))).toEqual([]);
  });

  it("moveIntentFor builds the standardMove of the group, or null when it is not legal", () => {
    expect(
      moveIntentFor(INTENTS, "p1", ["b", "a"].map(cardInstanceId), {
        kind: "battlefield",
        id: bf1,
      }),
    ).toEqual(move(["b", "a"], { kind: "battlefield", id: bf1 }));
    expect(
      moveIntentFor(INTENTS, "p1", ["a", "b"].map(cardInstanceId), {
        kind: "battlefield",
        id: bf2,
      }),
    ).toBeNull();
    expect(moveIntentFor(INTENTS, "p1", [], { kind: "battlefield", id: bf1 })).toBeNull();
  });

  it("in two-units both ready units in the Base move together to an empty battlefield", () => {
    const controller = createScenarioController("two-units");
    const intents = controller.legalIntents("p1");
    const units = movableUnits(intents);
    expect(units).toHaveLength(2);
    const [target] = groupMoveDestinations(intents, units);
    expect(target).toMatchObject({ kind: "battlefield" });
    const intent = moveIntentFor(intents, "p1", units, target!)!;
    expect(controller.dispatch(intent)).toEqual({ ok: true });
    const state = controller.getState();
    const bf = state.battlefields.find(
      (b) => target!.kind === "battlefield" && b.card === target!.id,
    )!;
    expect([...bf.units].sort()).toEqual([...units].sort());
  });

  it("in occupied-battlefield the exhausted unit cannot move", () => {
    const controller = createScenarioController("occupied-battlefield");
    const state = controller.getState();
    const exhausted = state.players.p1.base.filter(
      (id) => DECK_DEFS[state.cards[id]!.defId]!.type === "unit" && state.cards[id]!.exhausted,
    );
    expect(exhausted).toHaveLength(1);
    const units = movableUnits(controller.legalIntents("p1"));
    expect(units).toHaveLength(1);
    expect(units).not.toContain(exhausted[0]);
  });
});

describe("showdownSummary", () => {
  it("is null in a Neutral State", () => {
    const view = createScenarioController("two-units").getView("p1");
    expect(showdownSummary(view, DECK_DEFS, "p1")).toBeNull();
  });

  it("names the battlefield, the roles and who holds Focus from each seat", () => {
    const controller = createScenarioController("occupied-battlefield");
    const intents = controller.legalIntents("p1");
    const [unit] = movableUnits(intents);
    const occupied = controller.getState().battlefields.find((bf) => bf.units.length > 0)!;
    const intent = moveIntentFor(intents, "p1", [unit!], {
      kind: "battlefield",
      id: occupied.card,
    })!;
    expect(controller.dispatch(intent).ok).toBe(true);

    expect(showdownSummary(controller.getView("p1"), DECK_DEFS, "p1")).toEqual({
      battlefield: occupied.card,
      battlefieldName: "b-bf-3",
      kind: "Combat",
      attacker: "You",
      defender: "Opponent",
      focus: "You",
      passed: null,
      text: "Combat at b-bf-3 · Attacker: You · Defender: Opponent · Focus: You",
    });
    expect(showdownSummary(controller.getView("p2"), DECK_DEFS, "p2")?.text).toBe(
      "Combat at b-bf-3 · Attacker: Opponent · Defender: You · Focus: Opponent",
    );
  });

  it("a non-Combat Showdown has no Attacker or Defender", () => {
    const view = createScenarioController("showdown").getView("p1");
    expect(showdownSummary(view, DECK_DEFS, "p1")).toMatchObject({
      kind: "Showdown",
      attacker: null,
      defender: null,
      focus: "You",
    });
    expect(showdownSummary(view, DECK_DEFS, "p1")!.text).toMatch(/^Showdown at .+ · Focus: You$/);
  });
});

describe("combat damage assignment", () => {
  it("assign-damage leaves p1 to assign 2 damage between two units with 2 lethal each", () => {
    const controller = createScenarioController("assign-damage");
    const pending = combatAssignmentOf(controller.getView("p1").pendingDecision);
    expect(pending).not.toBeNull();
    expect(pending!.seat).toBe("p1");
    expect(pending!.total).toBe(2);
    expect(pending!.targets.map((t) => t.lethalRemaining)).toEqual([2, 2]);
    // The other seat does not see the options: nothing to assign there.
    expect(combatAssignmentOf(controller.getView("p2").pendingDecision)).toBeNull();
    expect(
      combatAssignmentOf(projectState(controller.getState(), "p2").pendingDecision),
    ).toBeNull();
  });

  it("assignmentProblem explains an illegal assignment with the validator's reason", () => {
    const targets = [
      { id: "x", lethalRemaining: 2, priority: 0 },
      { id: "y", lethalRemaining: 2, priority: 0 },
    ];
    expect(assignmentProblem(2, targets, { x: 2 })).toBeNull();
    expect(assignmentProblem(2, targets, { x: 1 })).toBe("Assign all 2 damage: 1 assigned.");
    expect(assignmentProblem(2, targets, { x: 2, y: 1 })).toBe("Assign all 2 damage: 3 assigned.");
    expect(assignmentProblem(2, targets, { x: 1, y: 1 })).toBe(
      "Assign lethal damage to one unit before damaging another.",
    );
    expect(assignmentProblem(5, targets, { x: 1, y: 4 })).toBe(
      "Every unit needs lethal damage before any unit takes more.",
    );
    expect(
      assignmentProblem(1, [{ id: "z", lethalRemaining: null, priority: 0 }, ...targets], { z: 1 }),
    ).toBe("A unit that can't be dealt damage only takes damage left over after lethal.");
    expect(
      assignmentProblem(
        2,
        [
          { id: "t", lethalRemaining: 2, priority: 0 },
          { id: "u", lethalRemaining: 2, priority: 1 },
        ],
        { u: 2 },
      ),
    ).toBe("Assign lethal damage to the units that come first before the others.");
    expect(assignmentProblem(2, targets, { x: -1, y: 3 })).toBe(
      "Damage must be a whole number of 0 or more.",
    );
  });

  it("the legal assignment resolves the Combat; the illegal one is refused", () => {
    const controller = createScenarioController("assign-damage");
    const pending = combatAssignmentOf(controller.getView("p1").pendingDecision)!;
    const [first, second] = pending.targets;
    const split = controller.dispatch({
      type: "decide",
      seat: "p1",
      decisionId: pending.decisionId,
      answer: { [first!.id]: 1, [second!.id]: 1 },
    });
    expect(split.ok).toBe(false);
    const legal = controller.dispatch({
      type: "decide",
      seat: "p1",
      decisionId: pending.decisionId,
      answer: { [first!.id]: 2 },
    });
    expect(legal).toEqual({ ok: true });
    const state = controller.getState();
    // The Defender's assignment is forced (one target), so the Combat resolves.
    expect(state.showdown).toBeNull();
    expect(state.pendingDecision).toBeNull();
    expect(state.cards[first!.id as never]).toBeUndefined();
  });
});

describe("table view of a Showdown", () => {
  it("the contested battlefield says who attacks, who defends and who holds Focus", () => {
    const controller = createScenarioController("assign-damage");
    const table = buildTableView(controller.getView("p1"), DECK_DEFS, "p1");
    const [contested] = table.battlefields.filter((bf) => bf.showdown !== null);
    expect(contested).toMatchObject({
      status: "contested",
      showdown: "Combat",
      showdownDetail: "Attacker: You · Defender: Opponent · Focus: None",
    });
    expect(table.battlefields.filter((bf) => bf.showdownDetail !== null)).toHaveLength(1);
  });
});

describe("the Showdown line shows who already passed Focus (#749)", () => {
  const passedBy = (seat: "p1" | "p2") => {
    const view = createScenarioController("showdown").getView("p1");
    return { ...view, showdown: { ...view.showdown!, focusPasses: [seat] } };
  };

  it("says 'Opponent passed' when the other seat passed", () => {
    const summary = showdownSummary(passedBy("p2"), DECK_DEFS, "p1");
    expect(summary).toMatchObject({ focus: "You", passed: "Opponent" });
    expect(summary!.text).toMatch(/ · Focus: You · Opponent passed$/);
  });

  it("says 'Bot passed' against the bot, in the summary and on the battlefield chip", () => {
    const view = passedBy("p2");
    expect(showdownSummary(view, DECK_DEFS, "p1", "Bot")!.text).toMatch(/ · Bot passed$/);
    const table = buildTableView(view, DECK_DEFS, "p1", undefined, { opponentName: "Bot" });
    expect(table.battlefields.find((bf) => bf.showdownDetail !== null)!.showdownDetail).toBe(
      "Focus: You · Bot passed",
    );
  });

  it("does not repeat the viewer's own pass", () => {
    expect(showdownSummary(passedBy("p1"), DECK_DEFS, "p1")!.passed).toBeNull();
  });
});
