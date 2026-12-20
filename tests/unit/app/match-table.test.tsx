// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { seatToAct } from "@/lib/sim/client";
import { MatchTable } from "@/app/practice/match-table";
import { createPracticeController } from "@/app/practice/practice-params";
import { cardInstanceId } from "@/lib/sim/engine";
import { DEFAULT_HOT_SEAT_PREFS } from "@/app/practice/practice-controls";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function renderTable(
  setup: Parameters<typeof createPracticeController>[0],
  label: string,
  prefs?: typeof DEFAULT_HOT_SEAT_PREFS,
) {
  const controller = createPracticeController(setup);
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <MatchTable sourceLabel={label} prefs={prefs} />
      </MatchProvider>,
    ),
  );
  return controller;
}

const table = () => container.querySelector<HTMLElement>('[data-testid="match-table"]');

describe("MatchTable", () => {
  it("exposes the state's seq on the table root", () => {
    const controller = renderTable({ kind: "scenario", id: "main-phase" }, "Scenario main-phase");
    expect(table()?.dataset.seq).toBe(String(controller.getState().seq));
  });

  it("follows the match: a dispatch updates data-seq", () => {
    const controller = renderTable({ kind: "scenario", id: "main-phase" }, "Scenario main-phase");
    const before = controller.getState().seq;
    act(() => {
      expect(controller.dispatch({ type: "endTurn", seat: "p1" }).ok).toBe(true);
    });
    expect(table()?.dataset.seq).toBe(String(before + 1));
  });

  it("has every area of the table", () => {
    renderTable({ kind: "seed", seed: 1, setup: "auto" }, "Seed 1");
    for (const area of ["opponent", "battlefields", "you", "hand", "panel"]) {
      expect(container.querySelector(`[data-area="${area}"]`), area).not.toBeNull();
    }
    for (const section of ["Chain", "Decision"]) {
      expect(container.querySelector('[data-area="panel"]')?.textContent).toContain(section);
    }
    expect(container.querySelector('[data-testid="log-section"]')?.textContent).toContain(
      "Turn log",
    );
  });

  it("draws one battlefield slot per battlefield in play", () => {
    const controller = renderTable({ kind: "seed", seed: 1, setup: "auto" }, "Seed 1");
    expect(container.querySelectorAll('[data-area="battlefield"]')).toHaveLength(
      controller.getState().battlefields.length,
    );
  });

  it("shows where the match came from and its phase", () => {
    renderTable({ kind: "seed", seed: 1, setup: "auto" }, "Seed 1");
    const header = container.querySelector("header")?.textContent ?? "";
    expect(header).toContain("Seed 1");
    expect(header).toContain("Mulligan");
  });

  it("shows the score and win condition in the header", () => {
    renderTable({ kind: "seed", seed: 1, setup: "auto" }, "Seed 1");
    const header = container.querySelector("header")!;
    expect(header.querySelector('[aria-label="You: 0 of 8 points"]')).not.toBeNull();
    expect(header.querySelector('[aria-label="Opponent: 0 of 8 points"]')).not.toBeNull();
    expect(header.textContent).toContain("First to 8");
  });

  it("names the turn once the game started, from the seat that acts", () => {
    renderTable({ kind: "scenario", id: "opponent-turn" }, "Scenario opponent-turn");
    const header = container.querySelector("header")?.textContent ?? "";
    expect(header).toContain("Turn 1");
    // Hot-seat: the screen switched to p2, whose turn it is.
    expect(header).toContain("Your turn");
    expect(header).toContain("Player 2");
  });
});

it("connects the practice hand to the table's legal play controls", () => {
  renderTable({ kind: "scenario", id: "main-three-runes" }, "Scenario main-three-runes");
  expect(container.querySelector('button[aria-label^="Select a-unit-2"]')).not.toBeNull();
});

describe("always-in-view actions (#272)", () => {
  it("keeps Chain and Decision in the panel and Setup behind a drawer toggle", () => {
    renderTable({ kind: "scenario", id: "main-three-runes" }, "Scenario main-three-runes");
    const panel = container.querySelector('[data-area="panel"]')!;
    const chain = panel.querySelector('[aria-label="Chain"]')!;
    const decision = panel.querySelector('[aria-label="Decision"]')!;
    expect(chain.compareDocumentPosition(decision) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const toggle = container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!;
    expect(toggle.getAttribute("aria-label")).toBe("Setup");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector("#practice-setup")).toBeNull();
    act(() => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector("#practice-setup")).not.toBeNull();
    act(() => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("marks the playing board so the phone fixes the hand and the Chain action", () => {
    renderTable({ kind: "scenario", id: "main-three-runes" }, "Scenario main-three-runes");
    expect(table()?.dataset.playing).toBe("true");
    act(() => root.unmount());
    root = createRoot(container);
    renderTable({ kind: "seed", seed: 1, setup: "auto" }, "Seed 1");
    expect(table()?.dataset.playing).toBeUndefined();
  });

  it("renders the play prompt inside the action bar", () => {
    renderTable({ kind: "scenario", id: "main-three-runes" }, "Scenario main-three-runes");
    const card = container.querySelector<HTMLButtonElement>(
      'button[aria-label^="Select a-unit-2"]',
    )!;
    act(() => card.click());
    const bar = container.querySelector('[data-testid="play-action"]');
    expect(bar?.querySelector('[role="status"]')?.textContent).toBe("Play a-unit-2?");
    expect(bar?.querySelector('button[aria-label="Cancel"]')).not.toBeNull();
    act(() => {
      bar!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector('[data-testid="play-action"]')).toBeNull();
  });
});

describe("hot-seat (#123)", () => {
  const button = (name: string) =>
    [...container.querySelectorAll("button")].find((b) => b.textContent === name);
  const checkbox = (label: string) =>
    [...container.querySelectorAll("label")]
      .find((l) => l.textContent?.includes(label))
      ?.querySelector("input") as HTMLInputElement;
  const viewerOfTable = () =>
    container.querySelector<HTMLElement>('[data-testid="table"]')?.dataset.viewer;
  const opponentHand = () =>
    [
      ...container.querySelectorAll('[aria-label="Cards in the opponent\'s hand"] [role="img"]'),
    ].map((card) => card.getAttribute("aria-label"));

  it("with auto-switch, ending p1's turn moves the table to p2's view", () => {
    const controller = renderTable({ kind: "scenario", id: "main-phase" }, "Scenario main-phase");
    expect(viewerOfTable()).toBe("p1");
    expect(table()?.dataset.seat).toBe("p1");
    act(() => {
      expect(controller.dispatch({ type: "endTurn", seat: "p1" }).ok).toBe(true);
    });
    expect(viewerOfTable()).toBe("p2");
    expect(container.querySelector('[data-testid="active-seat"]')?.textContent).toBe("Player 2");
    expect(container.querySelector("header")?.textContent).toContain("Your turn");
  });

  it("without auto-switch the screen keeps its seat", () => {
    const controller = renderTable({ kind: "scenario", id: "main-phase" }, "Scenario main-phase");
    act(() => container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!.click());
    act(() => checkbox("Switch to the player who acts").click());
    act(() => {
      controller.dispatch({ type: "endTurn", seat: "p1" });
    });
    expect(viewerOfTable()).toBe("p1");
    expect(container.querySelector("header")?.textContent).toContain("Opponent's turn");
    // Turning it back on goes to the seat that acts now.
    act(() => checkbox("Switch to the player who acts").click());
    expect(viewerOfTable()).toBe("p2");
  });

  it("the Playing as switch changes the seat by hand", () => {
    renderTable({ kind: "scenario", id: "main-phase" }, "Scenario main-phase");
    act(() => container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!.click());
    act(() => button("Player 2")!.click());
    expect(viewerOfTable()).toBe("p2");
    expect(button("Player 2")!.getAttribute("aria-pressed")).toBe("true");
    expect(button("Player 1")!.getAttribute("aria-pressed")).toBe("false");
  });

  it("reveal shows the opponent's hand by name and lists their Main Deck", () => {
    const controller = renderTable({ kind: "scenario", id: "main-phase" }, "Scenario main-phase");
    act(() => container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!.click());
    expect(opponentHand().every((label) => label === "Hidden card")).toBe(true);
    act(() => checkbox("Reveal the opponent").click());
    const names = controller
      .getState()
      .players.p2.hand.map((id) => controller.getState().cards[id]!.defId);
    expect(opponentHand().map((label) => label!.split(",")[0])).toEqual(names);
    act(() =>
      container
        .querySelector<HTMLButtonElement>(
          '[data-pile="main-deck"][aria-label^="Opponent: Main Deck"]',
        )!
        .click(),
    );
    expect(
      document.querySelector('[aria-label="Opponent: Main Deck, top first"]')?.children.length,
    ).toBe(controller.getState().players.p2.mainDeck.length);
    act(() =>
      document.querySelector<HTMLButtonElement>('button[aria-label="Close Main Deck"]')!.click(),
    );
    act(() => checkbox("Reveal the opponent").click());
    expect(opponentHand().every((label) => label === "Hidden card")).toBe(true);
  });

  it("the mulligan and Concede follow the active seat", () => {
    const controller = renderTable({ kind: "seed", seed: 1, setup: "auto" }, "Seed 1");
    const deciding = seatToAct(controller.getState())!;
    expect(deciding).toBe("p1");
    expect(table()?.dataset.seat).toBe(deciding);
    expect(container.textContent).toContain("Your mulligan");
    act(() => button("Concede")!.click());
    act(() => button("Concede game")!.click());
    const status = controller.getState().status;
    expect(status.kind === "finished" && status.winner).toBe(deciding === "p1" ? "p2" : "p1");
    expect(container.textContent).toContain("Opponent wins");
  });

  it("offers Restart and the seed only with the callbacks of a seeded match", () => {
    renderTable({ kind: "scenario", id: "main-phase" }, "Scenario main-phase");
    act(() => container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!.click());
    expect(button("New game")).toBeUndefined();
    expect(container.textContent).not.toContain("Copy link");
  });
});

describe("mobile decision sheet (#275)", () => {
  const original = window.matchMedia;
  beforeEach(() => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        matches: query.includes("899.98px"),
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  });
  afterEach(() => {
    Object.defineProperty(window, "matchMedia", { configurable: true, value: original });
  });

  it("is a labelled modal dialog that takes focus, hides the background and returns focus on resolve", () => {
    const controller = renderTable(
      { kind: "scenario", id: "replacement-enter-ready" },
      "Scenario replacement-enter-ready",
    );
    const help = container.querySelector<HTMLButtonElement>('header button[aria-label="Help"]')!;
    act(() => help.focus());
    expect(document.activeElement).toBe(help);
    const unit = controller
      .getState()
      .players.p1.hand.find((id) => controller.getState().cards[id]!.defId === "a-unit-2")!;
    const play = controller
      .legalIntents("p1")
      .find(
        (intent) =>
          intent.type === "playCard" &&
          cardInstanceId(intent.cardId) === unit &&
          intent.location?.kind === "base",
      )!;
    expect(play).toBeDefined();
    act(() => {
      expect(controller.dispatch(play).ok).toBe(true);
    });

    const sheet = container.querySelector<HTMLElement>('[data-testid="decision"]')!;
    expect(sheet.getAttribute("role")).toBe("dialog");
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    expect(sheet.getAttribute("aria-labelledby")).toBeTruthy();
    expect(sheet.dataset.modal).toBe("true");
    expect(document.activeElement).toBe(sheet.querySelector("h2"));
    expect(container.querySelector("header")!.hasAttribute("inert")).toBe(true);
    const panel = container.querySelector('[data-area="panel"]')!;
    expect(panel.parentElement!.firstElementChild!.hasAttribute("inert")).toBe(true);
    expect(panel.querySelector('[aria-label="Chain"]')!.hasAttribute("inert")).toBe(true);

    const yes = [...sheet.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Yes",
    )!;
    act(() => yes.click());
    expect(controller.getState().pendingDecision).toBeNull();
    expect(document.activeElement).toBe(help);
    expect(container.querySelector("header")!.hasAttribute("inert")).toBe(false);
  });

  it("does not steal focus while the Opponent is the one deciding", () => {
    renderTable({ kind: "scenario", id: "decision-opponent" }, "Scenario decision-opponent", {
      ...DEFAULT_HOT_SEAT_PREFS,
      autoSwitch: false,
    });
    const sheet = container.querySelector<HTMLElement>('[data-testid="decision"]')!;
    expect(sheet.getAttribute("role")).toBeNull();
    expect(sheet.dataset.modal).toBeUndefined();
    expect(container.querySelector("header")!.hasAttribute("inert")).toBe(false);
  });
});
