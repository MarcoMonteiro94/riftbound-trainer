import { describe, expect, it } from "vitest";
import { hashState, SEATS, type IntentInput, type Seat } from "@/lib/sim/engine";
import {
  createMatchController,
  decisionOffers,
  SCENARIOS,
  type MatchController,
  type MatchControllerOptions,
} from "@/lib/sim/client";
import { DECK_DEFS, duelConfig } from "@/lib/sim/client/fixtures/decks";

const OPTIONS: MatchControllerOptions = {
  config: duelConfig(7),
  defs: DECK_DEFS,
  viewer: "p1",
};

function actingSeat(controller: MatchController): Seat {
  return SEATS.find((seat) =>
    controller.legalIntents(seat).some((intent) => intent.type !== "concede"),
  )!;
}

function step(controller: MatchController, times: number): void {
  for (let i = 0; i < times; i++) {
    const options = controller
      .legalIntents(actingSeat(controller))
      .filter((intent) => intent.type !== "concede");
    const intent: IntentInput =
      options.find((o) => o.type === "mulligan" && o.cardIds.length === 0) ??
      options.find((o) => o.type === "playCard") ??
      options[0]!;
    expect(controller.dispatch(intent)).toEqual({ ok: true });
  }
}

describe("exportHistory / resume (#600)", () => {
  it("resumes to the same hash, with the same log and undo/redo", () => {
    const first = createMatchController(OPTIONS);
    step(first, 12);
    first.undo();
    first.undo();
    const saved = first.exportHistory();
    expect(saved.applied).toBeLessThan(saved.intents.length);

    const second = createMatchController({ ...OPTIONS, resume: saved });
    expect(hashState(second.getState())).toBe(hashState(first.getState()));
    expect(second.getLog()).toEqual(first.getLog());
    expect(second.getHistory().position).toBe(first.getHistory().position);
    expect(second.getHistory().total).toBe(first.getHistory().total);
    expect(second.canRedo()).toBe(true);

    // The undone future is intact: redo on both lands on the same state.
    first.redo();
    second.redo();
    expect(hashState(second.getState())).toBe(hashState(first.getState()));
    // And undo walks back through the resumed steps.
    while (first.canUndo()) {
      first.undo();
      second.undo();
    }
    expect(hashState(second.getState())).toBe(hashState(first.getState()));
  });

  it("resumes in the middle of a decision, and the decision is still answerable", () => {
    // The Abandoned Hall scenario ends on a pending Yes/No; its last intent goes to the saved log.
    const { config, defs, viewer, intents } = SCENARIOS["abandoned-hall"];
    const base = { config, defs, viewer, initialIntents: intents.slice(0, -1) };
    const first = createMatchController(base);
    expect(first.getState().pendingDecision).toBeNull();
    expect(first.dispatch(intents.at(-1)!)).toEqual({ ok: true });
    const pending = first.getState().pendingDecision;
    expect(pending?.kind).toBe("yesNo");

    const second = createMatchController({ ...base, resume: first.exportHistory() });
    expect(second.getState().pendingDecision).toEqual(pending);
    expect(hashState(second.getState())).toBe(hashState(first.getState()));
    const yes = decisionOffers(second.legalIntents("p1"), pending!.id).find(
      (offer) => offer.answer === true,
    )!;
    expect(second.dispatch(yes).ok).toBe(true);
    expect(second.getState().pendingDecision).toBeNull();
    // Undo goes back to the decision.
    expect(second.undo()).toBe(true);
    expect(second.getState().pendingDecision).toEqual(pending);
  });

  it("throws on a log that no longer applies (the caller falls back to a new match)", () => {
    const first = createMatchController(OPTIONS);
    step(first, 3);
    const saved = first.exportHistory();
    const broken = { intents: [...saved.intents].reverse(), applied: saved.applied };
    expect(() => createMatchController({ ...OPTIONS, resume: broken })).toThrow();
  });
});
