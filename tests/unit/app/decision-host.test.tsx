// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import { DecisionHost, decisionPanels } from "@/components/table/DecisionHost";
import { cardInstanceId, type Seat } from "@/lib/sim/engine";
import { OpponentNameProvider } from "@/components/table/opponent-name";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(controller: MatchController, seat: Seat = "p1", panels = decisionPanels) {
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <DecisionHost seat={seat} defs={controller.defs} panels={panels} />
      </MatchProvider>,
    ),
  );
  return controller;
}
const button = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (el) => el.textContent === name || el.getAttribute("aria-label") === name,
  );
const click = (el: HTMLElement | undefined) => {
  expect(el).toBeDefined();
  act(() => el!.click());
};
const type = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const lastIntent = (c: MatchController) => c.getLog().at(-1)!.intent;

describe("DecisionHost", () => {
  it("with nothing pending says so", () => {
    render(createScenarioController("main-phase"));
    expect(container.textContent).toBe("No decision pending.");
  });

  it("yesNo shows the question and Yes sends decide and closes the panel", () => {
    const c = render(createScenarioController("decision-yes-no"));
    const id = c.getState().pendingDecision!.id;
    expect(container.textContent).toContain("Use this optional effect?");
    click(button("Yes"));
    expect(lastIntent(c)).toMatchObject({
      type: "decide",
      seat: "p1",
      decisionId: id,
      answer: true,
    });
    expect(c.getState().pendingDecision).toBeNull();
    expect(container.textContent).toBe("No decision pending.");
  });

  it("yesNo No declines", () => {
    const c = render(createScenarioController("decision-yes-no"));
    click(button("No"));
    expect(lastIntent(c)).toMatchObject({ type: "decide", answer: false });
  });

  it("chooseMode confirms only with one mode chosen", () => {
    const c = render(createScenarioController("decision-choose-mode"));
    expect(container.textContent).toContain("Choose 1 mode.");
    const confirm = () => button("Confirm")!;
    expect(confirm().disabled).toBe(true);
    click(button("Mode 2"));
    expect(button("Mode 2")!.getAttribute("aria-pressed")).toBe("true");
    expect(confirm().disabled).toBe(false);
    click(button("Mode 1"));
    expect(confirm().disabled).toBe(true);
    expect(container.textContent).toContain("2 chosen.");
    click(button("Mode 1"));
    click(confirm());
    expect(lastIntent(c)).toMatchObject({ type: "decide", answer: ["1"] });
    expect(c.getState().pendingDecision).toBeNull();
  });

  it("replacement order: one button per effect, the pick is the one applied first", () => {
    const controller = createScenarioController("replacement-order");
    const play = controller
      .legalIntents("p1")
      .find(
        (intent) =>
          intent.type === "playCard" &&
          controller.getState().cards[cardInstanceId(intent.cardId)]?.defId === "a-unit-2",
      )!;
    controller.dispatch(play);
    const c = render(controller);
    expect(container.textContent).toContain("Choose which replacement effect applies first.");
    expect(container.querySelector('[aria-label="Choose modes"]')).toBeNull();
    // Candidates in order: enterReady (#1), enterExhausted (#2). Picking #1 first leaves
    // "exhausted" with the last word.
    click(button("a-unit-2 #1"));
    expect(lastIntent(c)).toMatchObject({ type: "decide", seat: "p1", answer: ["0"] });
    expect(c.getState().pendingDecision).toBeNull();
    const entered = c
      .getState()
      .players.p1.base.find((id) => c.getState().cards[id]!.defId === "a-unit-2")!;
    expect(c.getState().cards[entered]!.exhausted).toBe(true);
  });

  it("replacement: the question names the unit and the panel shows the source card", () => {
    const controller = createScenarioController("replacement-enter-ready");
    const play = controller
      .legalIntents("p1")
      .find(
        (intent) =>
          intent.type === "playCard" &&
          controller.getState().cards[cardInstanceId(intent.cardId)]?.defId === "a-unit-2",
      )!;
    controller.dispatch(play);
    render(controller);
    expect(container.textContent).toContain("Apply a-unit-2 to a-unit-2?");
    const source = container.querySelector('[data-testid="decision-source"]');
    expect(source?.textContent).toContain("a-unit-2");
    expect(container.querySelector("[data-highlighted]")).toBeNull();
  });

  it("chooseName asks for a free name and sends the trimmed answer", () => {
    const c = render(createScenarioController("decision-choose-name"));
    expect(container.textContent).toContain("Name a tag.");
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Tag name"]')!;
    const confirm = () => button("Confirm")!;
    expect(confirm().disabled).toBe(true);
    type(input, "   ");
    expect(confirm().disabled).toBe(true);
    expect(container.querySelector('[data-testid="name-problem"]')!.textContent).toBe(
      "Enter a name.",
    );
    type(input, " Poro ");
    expect(confirm().disabled).toBe(false);
    click(confirm());
    expect(lastIntent(c)).toMatchObject({ type: "decide", seat: "p1", answer: "Poro" });
    expect(c.getState().pendingDecision).toBeNull();
  });

  it("chooseNumber can't confirm outside the range", () => {
    const c = render(createScenarioController("decision-choose-number"));
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Amount"]')!;
    const confirm = () => button("Confirm")!;
    expect(input.value).toBe("0");
    expect(confirm().disabled).toBe(false);
    type(input, "3");
    expect(confirm().disabled).toBe(true);
    expect(container.querySelector('[data-testid="number-problem"]')!.textContent).toBe(
      "3 is not between 0 and 2.",
    );
    type(input, "");
    expect(confirm().disabled).toBe(true);
    click(button("More: Amount"));
    click(button("More: Amount"));
    expect(input.value).toBe("2");
    expect(button("More: Amount")!.disabled).toBe(true);
    click(confirm());
    expect(lastIntent(c)).toMatchObject({ type: "decide", answer: 2 });
  });

  it("the other seat sees that it is waiting, with no panel", () => {
    render(createScenarioController("decision-opponent"), "p1");
    expect(container.textContent).toBe("Waiting for Opponent to decide.");
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });

  it.each(["Ana", "Player 2"])(
    "names %s in the waiting text without an article (#1036)",
    (name) => {
      const controller = createScenarioController("decision-opponent");
      act(() =>
        root.render(
          <MatchProvider controller={controller}>
            <OpponentNameProvider value={name}>
              <DecisionHost seat="p1" defs={controller.defs} />
            </OpponentNameProvider>
          </MatchProvider>,
        ),
      );
      expect(container.textContent).toBe(`Waiting for ${name} to decide.`);
    },
  );

  it("playing as the Opponent answers the Opponent's decision", () => {
    const c = render(createScenarioController("decision-opponent"), "p2");
    click(button("No"));
    expect(lastIntent(c)).toMatchObject({ type: "decide", seat: "p2", answer: false });
  });

  it("a kind without a panel falls back to the legal answers and stays answerable", () => {
    const rest = Object.fromEntries(
      Object.entries(decisionPanels).filter(([kind]) => kind !== "chooseObjects"),
    );
    const c = render(createScenarioController("decision-fallback"), "p1", rest);
    expect(container.textContent).toContain("Choose an option.");
    const options = [...container.querySelectorAll("button")].map((b) => b.textContent);
    expect(options).toEqual(["a-unit-2", "a-unit-2", "a-discard", "a-discard"]);
    click(container.querySelector("button")!);
    expect(lastIntent(c)).toMatchObject({ type: "decide" });
    expect(c.getState().pendingDecision).toBeNull();
  });

  it("a known kind with its panel removed also falls back", () => {
    const rest = Object.fromEntries(
      Object.entries(decisionPanels).filter(([kind]) => kind !== "yesNo"),
    );
    const c = render(createScenarioController("decision-yes-no"), "p1", rest);
    expect(container.textContent).toContain("Choose an option.");
    click(button("Yes"));
    expect(lastIntent(c)).toMatchObject({ type: "decide", answer: true });
  });

  it("chooseObjects up to 2: counts, caps at 2 and confirms the chosen", () => {
    const c = render(createScenarioController("decision-choose-objects"));
    const options = c.getState().pendingDecision!.options as string[];
    expect(options).toHaveLength(4);
    expect(container.textContent).toContain("a-exhaust-two: exhaust up to 2 units");
    const counter = () => container.querySelector('[data-testid="objects-counter"]')!.textContent;
    const confirm = () => button("Confirm")!;
    const items = () => [...container.querySelectorAll<HTMLButtonElement>("ul button")];
    expect(counter()).toBe("0 of up to 2 chosen");
    click(items()[0]);
    click(items()[1]);
    expect(counter()).toBe("2 of up to 2 chosen");
    // A 3rd does not select: the rest are disabled.
    expect(items()[2]!.disabled).toBe(true);
    click(items()[2]);
    expect(counter()).toBe("2 of up to 2 chosen");
    click(items()[0]);
    expect(counter()).toBe("1 of up to 2 chosen");
    click(items()[2]);
    click(confirm());
    expect(lastIntent(c)).toMatchObject({ type: "decide", answer: [options[1], options[2]] });
    expect(c.getState().pendingDecision).toBeNull();
  });

  it("chooseObjects up to 2 confirms with none chosen", () => {
    const c = render(createScenarioController("decision-choose-objects"));
    expect(button("Confirm")!.disabled).toBe(false);
    click(button("Confirm"));
    expect(lastIntent(c)).toMatchObject({ type: "decide", answer: [] });
  });

  it("friendly-only targets show the sides and warning and still confirm the chosen (#735)", () => {
    const controller = createScenarioController("disintegrate-friendlies");
    const state = controller.getState();
    const card = state.players.p1.hand.find(
      (id) => controller.defs[state.cards[id]!.defId]?.name === "Disintegrate",
    )!;
    controller.dispatch(
      controller
        .legalIntents("p1")
        .find((intent) => intent.type === "playCard" && intent.cardId === card)!,
    );
    const c = render(controller);
    expect(container.textContent).toContain("Disintegrate: choose a target");
    expect(container.querySelector('[data-testid="target-sides"]')?.textContent).toBe(
      "2 friendly · 0 enemy",
    );
    expect(container.querySelector('[data-testid="friendly-target-warning"]')?.textContent).toBe(
      "No enemy targets: only friendly targets are legal.",
    );
    const option = c.getState().pendingDecision!.options[0] as string;
    click(container.querySelector<HTMLButtonElement>("ul button")!);
    click(button("Confirm"));
    expect(lastIntent(c)).toMatchObject({ type: "decide", answer: [option] });
    expect(c.getState().pendingDecision).toBeNull();
  });

  it("orderItems lists what each trigger does and how the Chain reads the order (#742)", () => {
    render(createScenarioController("trigger-order-742"));
    const effects = [...container.querySelectorAll('[data-testid="order-effect"]')].map(
      (node) => node.textContent,
    );
    expect(effects).toHaveLength(2);
    expect(effects.join("|")).toContain("When I conquer or hold, gain 2 XP.");
    expect(effects.join("|")).toContain("You may: When you hold here, you may move a unit");
    expect(container.textContent).toContain("goes on the Chain first, so it resolves last");
  });

  it("orderItems moves items up and down and sends the order", () => {
    const c = render(createScenarioController("decision-order-items"));
    const [first, second] = c.getState().pendingDecision!.options as string[];
    const rows = () => [...container.querySelectorAll("ol li")].map((li) => li.textContent);
    expect(rows()[0]).toContain("a-trigger-x");
    expect(rows()[1]).toContain("a-trigger-y");
    expect(button("Move a-trigger-x · Triggered ability up")!.disabled).toBe(true);
    click(button("Move a-trigger-y · Triggered ability up"));
    expect(rows()[0]).toContain("a-trigger-y");
    click(button("Move a-trigger-y · Triggered ability down"));
    click(button("Move a-trigger-x · Triggered ability down"));
    expect(rows()[0]).toContain("a-trigger-y");
    click(button("Confirm order"));
    expect(lastIntent(c)).toMatchObject({ type: "decide", answer: [second, first] });
    // Both triggers went on the chain.
    expect(c.getState().chain.items.map((item) => item.sourceId)).toHaveLength(2);
  });

  it("distribute 3 confirms only when the parts add up to 3", () => {
    const c = render(createScenarioController("decision-distribute"));
    const status = () => container.querySelector('[data-testid="distribute-left"]')!.textContent;
    const confirm = () => button("Confirm")!;
    expect(container.textContent).toContain("Split 3 among the targets.");
    // Starts at the least each (1): 1 is left.
    expect(status()).toBe("1 left to assign. (1 left)");
    expect(confirm().disabled).toBe(true);
    const more = [...container.querySelectorAll<HTMLButtonElement>('button[aria-label^="More: "]')];
    click(more[0]);
    expect(status()).toBe("Ready to confirm.");
    expect(confirm().disabled).toBe(false);
    click(more[1]);
    expect(confirm().disabled).toBe(true);
    expect(status()).toContain("1 too many.");
    const less = [...container.querySelectorAll<HTMLButtonElement>('button[aria-label^="Less: "]')];
    // The least each is 1: a part can't go below it.
    expect(less[1]!.disabled).toBe(false);
    click(less[1]);
    click(confirm());
    expect(lastIntent(c)).toMatchObject({ type: "decide", answer: { c90: 2, c93: 1 } });
    expect(c.getState().pendingDecision).toBeNull();
  });

  it("chooseTopOrBottom shows the source card and Top/Bottom buttons", () => {
    const c = render(createScenarioController("decision-top-or-bottom"));
    expect(container.querySelector('[aria-label="Top or bottom"]')).not.toBeNull();
    const source = container.querySelector('[data-testid="decision-source"]')!;
    expect(source.textContent).toContain("Altar of Memories");
    expect(source.textContent).toContain("top or bottom of your Main Deck");
    expect(source.querySelector('[data-testid="card-art-frame"]')).not.toBeNull();
    expect(container.textContent).toContain("Put the card on the top or bottom of the Main Deck.");
    expect(container.textContent).not.toContain("Choose an option.");
    click(button("Bottom"));
    expect(lastIntent(c)).toMatchObject({ type: "decide", seat: "p1", answer: "Bottom" });
    expect(c.getState().pendingDecision).toBeNull();
  });

  it("chooseOption has its own panel naming the source card and options", () => {
    const c = render(createScenarioController("decision-choose-option"));
    expect(container.querySelector('[aria-label="Choose an option"]')).not.toBeNull();
    const source = container.querySelector('[data-testid="decision-source"]')!;
    expect(source.textContent).toContain("Party Favors");
    expect(source.textContent).toContain("Each other player chooses Cards or Runes");
    expect(container.textContent).toContain("Choose one: Cards or Runes.");
    expect(container.textContent).not.toContain("Choose an option.");
    click(button("Runes"));
    expect(lastIntent(c)).toMatchObject({ type: "decide", seat: "p1", answer: "Runes" });
    expect(c.getState().pendingDecision).toBeNull();
  });

  it("choosePlayer shows the source card and labels the seats You and Opponent", () => {
    const c = render(createScenarioController("decision-choose-player"));
    expect(container.querySelector('[aria-label="Choose a player"]')).not.toBeNull();
    const source = container.querySelector('[data-testid="decision-source"]')!;
    expect(source.textContent).toContain("Bewitching Spirit");
    expect(source.textContent).toContain("choose a player");
    expect(container.textContent).toContain("Choose a player.");
    expect(button("p2")).toBeUndefined();
    click(button("Opponent"));
    expect(lastIntent(c)).toMatchObject({ type: "decide", seat: "p1", answer: "p2" });
    expect(c.getState().pendingDecision).toBeNull();
  });

  it("combat damage keeps its own panel", () => {
    render(createScenarioController("assign-damage"));
    expect(container.querySelector('form[aria-label="Assign combat damage"]')).not.toBeNull();
  });
});
