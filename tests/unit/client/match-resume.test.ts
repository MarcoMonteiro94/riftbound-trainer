import { describe, expect, it } from "vitest";
import { hashState, SEATS, type IntentInput, type Seat } from "@/lib/sim/engine";
import {
  createMatchController,
  decisionOffers,
  SCENARIOS,
  type MatchController,
  type MatchControllerOptions,
} from "@/lib/sim/client";
import type { ResumeHistory } from "@/lib/sim/client/match-controller";
import { DECK_DEFS, duelConfig } from "@/lib/sim/client/fixtures/decks";
import { SCRIPTED_DEFS, scriptedDuelConfig } from "@/lib/sim/client/fixtures/scripted-decks";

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

/** Gatilho obrigatório próprio do p1 na chain, já com o passe automático (#641). */
function reachTrigger(controller: MatchController): void {
  const triggerUnit = (seat: Seat): IntentInput | undefined => {
    const state = controller.getState();
    return controller
      .legalIntents(seat)
      .find(
        (intent) =>
          intent.type === "playCard" &&
          state.cards[intent.cardId as keyof typeof state.cards]?.defId === "s-a-trigger-unit",
      );
  };
  for (let guard = 0; guard < 400; guard += 1) {
    if (controller.getState().chain.items.at(-1)?.origin === "triggered") return;
    const seat = actingSeat(controller);
    const legal = controller.legalIntents(seat).filter((intent) => intent.type !== "concede");
    const intent: IntentInput | undefined =
      legal.find((i) => i.type === "mulligan" && i.cardIds.length === 0) ??
      (seat === "p1" ? triggerUnit(seat) : undefined) ??
      legal.find((i) => i.type === "activateRune") ??
      legal.find((i) => i.type === "startGame") ??
      legal.find((i) => i.type === "passPriority") ??
      legal.find((i) => i.type === "endTurn") ??
      legal[0];
    if (!intent) throw new Error("no legal intent while reaching the trigger");
    expect(controller.dispatch(intent).ok).toBe(true);
  }
  throw new Error("no trigger reached");
}

type ResumedWithAuto = ResumeHistory & { readonly auto?: readonly number[] };

describe("exportHistory / resume keeps automatic passes (#1139)", () => {
  const AUTO_OPTIONS: MatchControllerOptions = {
    config: scriptedDuelConfig(11),
    defs: SCRIPTED_DEFS,
    viewer: "p1",
    autoResolveTriggers: true,
  };

  it("grouping of a play and its automatic trigger pass survives resume", () => {
    const first = createMatchController(AUTO_OPTIONS);
    reachTrigger(first);
    expect(first.getLog().at(-1)!.intent).toMatchObject({ type: "passPriority", seat: "p1" });
    const saved = first.exportHistory() as unknown as ResumedWithAuto;
    expect(saved.auto).toEqual([saved.intents.length - 1]);

    const second = createMatchController({ ...AUTO_OPTIONS, resume: saved });
    expect(hashState(second.getState())).toBe(hashState(first.getState()));
    expect(second.getHistory().position).toBe(first.getHistory().position);
    expect(second.getHistory().total).toBe(first.getHistory().total);

    expect(second.undo()).toBe(true);
    expect(first.undo()).toBe(true);
    expect(second.getState().chain.items).toHaveLength(0);
    expect(hashState(second.getState())).toBe(hashState(first.getState()));
    expect(second.canRedo()).toBe(true);

    // The auto pass of the undone future also survives a save after the undo.
    const undone = first.exportHistory() as unknown as ResumedWithAuto;
    expect(undone.applied).toBeLessThan(undone.intents.length);
    expect(undone.auto).toEqual([undone.intents.length - 1]);
    const third = createMatchController({ ...AUTO_OPTIONS, resume: undone });
    expect(third.canRedo()).toBe(true);
    expect(third.redo()).toBe(true);
    expect(second.redo()).toBe(true);
    expect(first.redo()).toBe(true);
    expect(hashState(third.getState())).toBe(hashState(second.getState()));
    expect(hashState(second.getState())).toBe(hashState(first.getState()));
    expect(second.getState().chain.priority).toBe("p2");
  });

  it("accepts an older save without the auto marker and rejects bad indices", () => {
    const first = createMatchController(AUTO_OPTIONS);
    reachTrigger(first);
    const saved = first.exportHistory() as unknown as ResumedWithAuto;
    const legacy = { intents: saved.intents, applied: saved.applied };
    const resumed = createMatchController({ ...AUTO_OPTIONS, resume: legacy });
    expect(hashState(resumed.getState())).toBe(hashState(first.getState()));
    expect(() =>
      createMatchController({
        ...AUTO_OPTIONS,
        resume: { ...saved, auto: [99] } as unknown as ResumeHistory,
      }),
    ).toThrow();
  });
});
