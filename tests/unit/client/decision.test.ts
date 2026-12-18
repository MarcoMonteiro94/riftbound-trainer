import { describe, expect, it } from "vitest";
import { cardInstanceId, type PendingDecision } from "@/lib/sim/engine";
import {
  chooseNameInputLabel,
  chooseNameProblem,
  chooseNameQuestion,
  chooseOptionQuestion,
  createScenarioController,
  decideIntentFor,
  decisionOffers,
  describeAnswer,
  describeItem,
  describeItems,
  distributeBounds,
  distributionProblem,
  moveItem,
  objectBounds,
  objectsCounter,
  objectsInstruction,
  objectsProblem,
  peekInstruction,
  modeBounds,
  modeProblem,
  numberBounds,
  numberProblem,
  playerChoiceLabel,
  replacementOrderOptions,
  topOrBottomQuestion,
  yesNoQuestion,
} from "@/lib/sim/client";

const decision = (kind: string, params: PendingDecision["params"], options = []) =>
  ({ id: "d1", seat: "p1", kind, options, params, resume: {} }) as unknown as PendingDecision;

describe("decision scenarios", () => {
  it.each([
    ["decision-yes-no", "yesNo", "p1"],
    ["decision-choose-mode", "chooseMode", "p1"],
    ["decision-choose-number", "chooseNumber", "p1"],
    ["decision-choose-name", "chooseName", "p1"],
    ["decision-fallback", "chooseObjects", "p1"],
    ["decision-choose-objects", "chooseObjects", "p1"],
    ["decision-order-items", "orderItems", "p1"],
    ["decision-distribute", "distribute", "p1"],
    ["decision-opponent", "yesNo", "p2"],
    ["decision-top-or-bottom", "chooseTopOrBottom", "p1"],
    ["decision-choose-option", "chooseOption", "p1"],
    ["decision-choose-player", "choosePlayer", "p1"],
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

  it("chooseName asks to name or choose a tag or spell, and rejects a blank name", () => {
    expect(chooseNameQuestion(decision("chooseName", { among: "tag" }))).toBe("Name a tag.");
    expect(chooseNameQuestion(decision("chooseName", { among: "spell" }))).toBe("Name a spell.");
    expect(
      chooseNameQuestion(decision("chooseName", { among: "tag" }, ["Bird", "Cat"] as never)),
    ).toBe("Choose a tag.");
    expect(chooseNameInputLabel(decision("chooseName", { among: "tag" }))).toBe("Tag name");
    expect(chooseNameInputLabel(decision("chooseName", { among: "spell" }))).toBe("Spell name");
    expect(chooseNameProblem("")).toBe("Enter a name.");
    expect(chooseNameProblem("  ")).toBe("Enter a name.");
    expect(chooseNameProblem("Poro")).toBeNull();
    expect(chooseNameProblem(null)).toBe("Enter a name.");
  });

  it("chooseOption asks which labelled option to pick", () => {
    expect(chooseOptionQuestion(decision("chooseOption", {}, ["Cards", "Runes"] as never))).toBe(
      "Choose one: Cards or Runes.",
    );
    expect(chooseOptionQuestion(decision("chooseOption", {}, ["Cards"] as never))).toBe(
      "Choose Cards.",
    );
    expect(chooseOptionQuestion(decision("chooseOption", {}))).toBe("Choose an option.");
  });

  it("chooseTopOrBottom asks where the card goes", () => {
    expect(topOrBottomQuestion).toBe("Put the card on the top or bottom of the Main Deck.");
  });

  it("choosePlayer labels the seats from the deciding player's view", () => {
    expect(playerChoiceLabel("p1", "p1")).toBe("You");
    expect(playerChoiceLabel("p2", "p1")).toBe("Opponent");
    expect(playerChoiceLabel("p2", "p2")).toBe("You");
    expect(playerChoiceLabel("p1", "p2")).toBe("Opponent");
  });

  it("choosePlayer names the other seat Bot against the bot", () => {
    expect(playerChoiceLabel("p1", "p1", "Bot")).toBe("You");
    expect(playerChoiceLabel("p2", "p1", "Bot")).toBe("Bot");
    expect(playerChoiceLabel("p1", "p2", "Bot")).toBe("Bot");
    expect(playerChoiceLabel("p2", "p2", "Bot")).toBe("You");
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

describe("#119 helpers", () => {
  it("objects: bounds are capped at the options and the texts say how many", () => {
    const four = ["a", "b", "c", "d"] as never;
    const upTo2 = objectBounds(decision("chooseObjects", { min: 0, max: 2 }, four));
    expect(upTo2).toEqual({ min: 0, max: 2, options: 4 });
    expect(objectsInstruction(upTo2)).toBe("Choose up to 2 objects.");
    expect(objectsCounter(1, upTo2)).toBe("1 of up to 2 chosen");
    expect(objectsProblem(3, upTo2)).toBe("Choose up to 2 objects.");
    expect(objectsProblem(2, upTo2)).toBeNull();
    const any = objectBounds(decision("chooseObjects", { min: 0, max: 9 }, four));
    expect(any.max).toBe(4);
    expect(objectsInstruction(any)).toBe("Choose any number of objects.");
    const exact = objectBounds(decision("chooseObjects", { min: 1, max: 1 }, four));
    expect(objectsInstruction(exact)).toBe("Choose 1 object.");
    expect(objectsCounter(0, exact)).toBe("0 of 1 chosen");
    expect(objectsInstruction({ min: 1, max: 3, options: 4 })).toBe("Choose 1 to 3 objects.");
  });

  it("peek: the heading names the source, the deck and how many to choose (#474)", () => {
    expect(peekInstruction({ min: 1, max: 1, options: 3 }, "Stacked Deck", "yours")).toBe(
      "Stacked Deck: top 3 of your Main Deck · choose 1",
    );
    expect(peekInstruction({ min: 0, max: 2, options: 4 }, null, "opponent's")).toBe(
      "Top 4 of the opponent's Main Deck · choose up to 2",
    );
    expect(peekInstruction({ min: 0, max: 3, options: 3 }, "X", "yours")).toBe(
      "X: top 3 of your Main Deck · choose any",
    );
    expect(peekInstruction({ min: 1, max: 2, options: 3 }, "X", "yours")).toBe(
      "X: top 3 of your Main Deck · choose 1 to 2",
    );
  });

  it("moveItem moves one item and keeps the rest in order", () => {
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(moveItem(["a", "b"], 0, 9)).toEqual(["b", "a"]);
    expect(moveItem(["a", "b"], 5, 0)).toEqual(["a", "b"]);
  });

  it("distribute: the problem says what is missing", () => {
    const bounds = distributeBounds(decision("distribute", { total: 3, minEach: 1 }));
    expect(bounds).toEqual({ total: 3, minEach: 1 });
    expect(distributionProblem(["a", "b"], { a: 1, b: 1 }, bounds)).toBe("1 left to assign.");
    expect(distributionProblem(["a", "b"], { a: 2, b: 2 }, bounds)).toBe("1 too many.");
    expect(distributionProblem(["a", "b"], { a: 3, b: 0 }, bounds)).toBe(
      "Each target needs at least 1.",
    );
    expect(distributionProblem(["a", "b"], { a: 2, b: 1 }, bounds)).toBeNull();
  });

  it("items: cards by name, a pending trigger by its source, duplicates numbered", () => {
    const c = createScenarioController("decision-order-items");
    const view = c.getView("p1");
    const [first, second] = c.getState().pendingDecision!.options as string[];
    expect(describeItem(view, c.defs, first!)).toBe("a-trigger-x · Triggered ability");
    expect(describeItem(view, c.defs, second!)).toBe("a-trigger-y · Triggered ability");
    expect(describeItem(view, c.defs, "nope")).toBe("Unknown item");
    const hand = view.players.p1.hand;
    const names = describeItems(view, c.defs, [hand[0]!, hand[0]!]);
    expect(Object.keys(names)).toHaveLength(1);
    const twins = describeItems(view, c.defs, [first!, first!, second!]);
    expect(twins[second!]).toBe("a-trigger-y · Triggered ability");
  });
});

describe("replacement order (372)", () => {
  const orderDecision = (sources: unknown, options: string[]) =>
    decision(
      "chooseMode",
      { pick: 1, replacement: true, replacementOrder: true, replacementSources: sources } as never,
      options as never,
    );

  it("labels each effect by its source card, numbering the ones that share a name", () => {
    const options = replacementOrderOptions(
      orderDecision(["Guard", "Guard", "Hourglass"], ["0", "1", "2"]),
    );
    expect(options).toEqual([
      { answer: ["0"], label: "Guard #1" },
      { answer: ["1"], label: "Guard #2" },
      { answer: ["2"], label: "Hourglass" },
    ]);
  });

  it("names an effect whose source is not visible generically", () => {
    expect(replacementOrderOptions(orderDecision([null, "Guard"], ["0", "1"]))).toEqual([
      { answer: ["0"], label: "Replacement effect" },
      { answer: ["1"], label: "Guard" },
    ]);
  });

  it("is null for a decision that is not a replacement order", () => {
    expect(
      replacementOrderOptions(decision("chooseMode", { pick: 1 }, ["0", "1"] as never)),
    ).toBeNull();
    expect(replacementOrderOptions(decision("yesNo", { replacement: true }))).toBeNull();
  });

  it("the replacement-order scenario asks the order once the unit is played", () => {
    const c = createScenarioController("replacement-order");
    const play = c
      .legalIntents("p1")
      .find(
        (intent) =>
          intent.type === "playCard" &&
          c.getState().cards[cardInstanceId(intent.cardId)]?.defId === "a-unit-2",
      );
    expect(play).toBeDefined();
    expect(c.dispatch(play!).ok).toBe(true);
    const pending = c.getView("p1").pendingDecision!;
    expect(pending.seat).toBe("p1");
    expect(replacementOrderOptions(pending)?.map((o) => o.label)).toEqual([
      "a-unit-2 #1",
      "a-unit-2 #2",
    ]);
    // The opponent's view carries neither the names nor the options.
    const seen = c.getView("p2").pendingDecision!;
    expect(seen.params).toEqual({ replacement: true });
    expect(replacementOrderOptions(seen)).toBeNull();
  });
});
