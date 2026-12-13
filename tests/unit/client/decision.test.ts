import { describe, expect, it } from "vitest";
import type { PendingDecision } from "@/lib/sim/engine";
import {
  createScenarioController,
  decideIntentFor,
  decisionOffers,
  describeAnswer,
  modeBounds,
  modeProblem,
  numberBounds,
  numberProblem,
  yesNoQuestion,
} from "@/lib/sim/client";

const decision = (kind: string, params: PendingDecision["params"], options = []) =>
  ({ id: "d1", seat: "p1", kind, options, params, resume: {} }) as unknown as PendingDecision;

describe("decision scenarios", () => {
  it.each([
    ["decision-yes-no", "yesNo", "p1"],
    ["decision-choose-mode", "chooseMode", "p1"],
    ["decision-choose-number", "chooseNumber", "p1"],
    ["decision-fallback", "chooseObjects", "p1"],
    ["decision-opponent", "yesNo", "p2"],
  ] as const)("%s leaves a %s decision pending for %s", (id, kind, seat) => {
    const pending = createScenarioController(id).getState().pendingDecision;
    expect(pending?.kind).toBe(kind);
    expect(pending?.seat).toBe(seat);
  });

  it("decision-choose-number asks a number from 0 to 2", () => {
    const pending = createScenarioController("decision-choose-number").getState().pendingDecision!;
    expect(numberBounds(pending)).toEqual({ min: 0, max: 2 });
  });
});

describe("decision helpers", () => {
  it("yesNo asks about the optional effect, naming the cost a yes pays", () => {
    expect(yesNoQuestion(decision("yesNo", {}))).toBe("Use this optional effect?");
    expect(
      yesNoQuestion(
        decision("yesNo", { cost: { energy: 2, power: ["fury", "C"] }, domains: ["fury"] }),
      ),
    ).toBe("Pay 2 Energy and 2 Fury Power to use this optional effect?");
    expect(
      yesNoQuestion(decision("yesNo", { cost: { energy: 0, power: ["A"] }, domains: [] })),
    ).toBe("Pay 1 Power of any domain to use this optional effect?");
  });

  it("yesNo names the keyword of an optional additional cost and the total it pays", () => {
    expect(
      yesNoQuestion(
        decision("yesNo", {
          keyword: "accelerate",
          cost: { energy: 6, power: ["C"] },
          domains: ["fury"],
        }),
      ),
    ).toBe("Pay 6 Energy and 1 Fury Power in total to use Accelerate?");
    expect(yesNoQuestion(decision("yesNo", { keyword: "showOff" }))).toBe("Use Show Off?");
  });

  it("chooseMode bounds: pick, an optional min, repeat", () => {
    expect(modeBounds(decision("chooseMode", { pick: 1 }))).toEqual({
      min: 1,
      max: 1,
      repeat: false,
    });
    expect(modeBounds(decision("chooseMode", { pick: 2, min: 0, repeat: true }))).toEqual({
      min: 0,
      max: 2,
      repeat: true,
    });
  });

  it("chooseMode explains how many modes are still missing or too many", () => {
    const one = { min: 1, max: 1, repeat: false };
    expect(modeProblem(0, one)).toBe("Choose 1 mode.");
    expect(modeProblem(1, one)).toBeNull();
    expect(modeProblem(2, one)).toBe("Choose 1 mode.");
    expect(modeProblem(3, { min: 0, max: 2, repeat: false })).toBe("Choose up to 2 modes.");
    expect(modeProblem(0, { min: 1, max: 2, repeat: false })).toBe("Choose 1 to 2 modes.");
  });

  it("chooseNumber rejects a number outside the range or not a whole number", () => {
    const range = { min: 0, max: 2 };
    expect(numberProblem(0, range)).toBeNull();
    expect(numberProblem(2, range)).toBeNull();
    expect(numberProblem(3, range)).toBe("3 is not between 0 and 2.");
    expect(numberProblem(-1, range)).toBe("-1 is not between 0 and 2.");
    expect(numberProblem(null, range)).toBe("Enter a number.");
    expect(numberProblem(1.5, range)).toBe("Enter a whole number.");
  });

  it("describes any answer for the fallback list", () => {
    const names = (id: string) => (id === "c70" ? "a-unit-2" : null);
    expect(describeAnswer(true, names)).toBe("Yes");
    expect(describeAnswer(false, names)).toBe("No");
    expect(describeAnswer(3, names)).toBe("3");
    expect(describeAnswer(["c70", "x"], names)).toBe("a-unit-2, x");
    expect(describeAnswer([], names)).toBe("None");
    expect(describeAnswer({ c70: 2 }, names)).toBe("a-unit-2: 2");
    expect(describeAnswer(null, names)).toBe("None");
  });
});

describe("answering", () => {
  it("decisionOffers lists the legal decide intents of the pending decision", () => {
    const c = createScenarioController("decision-fallback");
    const pending = c.getState().pendingDecision!;
    const offers = decisionOffers(c.legalIntents("p1"), pending.id);
    expect(offers.map((o) => o.answer)).toEqual(pending.options.map((option) => [option]));
    expect(decisionOffers(c.legalIntents("p2"), pending.id)).toEqual([]);
  });

  it("decideIntentFor reuses the legal intent (its payment) or builds a plain one", () => {
    const c = createScenarioController("decision-choose-number");
    const pending = c.getState().pendingDecision!;
    const intents = c.legalIntents("p1");
    expect(decideIntentFor(intents, "p1", pending.id, 2)).toEqual({
      type: "decide",
      seat: "p1",
      decisionId: pending.id,
      answer: 2,
    });
    expect(decideIntentFor([], "p1", pending.id, 9)).toEqual({
      type: "decide",
      seat: "p1",
      decisionId: pending.id,
      answer: 9,
    });
  });

  it("check is a dry run: it never changes the match", () => {
    const c = createScenarioController("decision-choose-number");
    const pending = c.getState().pendingDecision!;
    const version = c.getVersion();
    const intent = (answer: number) =>
      ({ type: "decide", seat: "p1", decisionId: pending.id, answer }) as const;
    expect(c.check(intent(2)).ok).toBe(true);
    expect(c.check(intent(3)).ok).toBe(false);
    expect(c.getVersion()).toBe(version);
    expect(c.getState().pendingDecision?.id).toBe(pending.id);
  });
});
