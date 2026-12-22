// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PracticeSession } from "@/app/practice/practice-session";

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

function renderSession() {
  act(() =>
    root.render(
      <PracticeSession
        setup={{ kind: "seed", seed: 1, vs: "hotseat" }}
        onNewGame={() => undefined}
        onDecksChange={vi.fn()}
        onVsChange={vi.fn()}
      />,
    ),
  );
}

function buttonByText(scope: ParentNode, text: string): HTMLButtonElement {
  const button = [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
    (candidate) => candidate.textContent?.trim() === text,
  );
  expect(button, text).toBeDefined();
  return button!;
}

function buttonByLabel(scope: ParentNode, label: string): HTMLButtonElement {
  const button = scope.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  expect(button, label).not.toBeNull();
  return button!;
}

function openSetup() {
  const toggle = container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!;
  if (toggle.getAttribute("aria-expanded") !== "true") act(() => toggle.click());
}

function chooseDeck(side: "p1" | "p2", value: string) {
  const select = container.querySelector<HTMLSelectElement>(`#practice-deck-${side}`)!;
  act(() => select.focus());
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
  act(() => {
    setter.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  return select;
}

function pressTab(target: HTMLElement, shiftKey = false) {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
}

const header = () => container.querySelector<HTMLElement>('[data-testid="match-header"]')!;
const board = () => container.querySelector<HTMLElement>('[data-area="field"]')!.parentElement!;

function expectInert(element: HTMLElement, label: string) {
  expect(element.closest("[inert]"), `${label} inert`).not.toBeNull();
  expect(element.closest('[aria-hidden="true"]'), `${label} aria-hidden`).not.toBeNull();
}

function expectRestored(element: HTMLElement, label: string) {
  expect(element.closest("[inert]"), `${label} inert restored`).toBeNull();
  expect(element.closest('[aria-hidden="true"]'), `${label} aria-hidden restored`).toBeNull();
}

describe("#1186 inline confirmation dialogs", () => {
  it("exposes the abandon confirmation as a modal dialog, traps focus, makes the board inert and restores focus", () => {
    renderSession();
    act(() => buttonByText(container, "Keep hand").click());
    const play = [...container.querySelectorAll<HTMLAnchorElement>("a")].find(
      (link) => link.textContent?.trim() === "Play",
    )!;
    expect(play).toBeDefined();
    act(() => play.focus());
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    act(() => play.dispatchEvent(click));
    expect(click.defaultPrevented).toBe(true);

    const dialog = container.querySelector<HTMLElement>('[data-testid="abandon-confirm"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-label")).toBe("Confirm abandon match");
    expect(dialog.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(dialog.getAttribute("aria-describedby")!)?.textContent).toBe(
      "Abandon current match?",
    );
    const keep = buttonByText(dialog, "Keep playing");
    const confirm = buttonByText(dialog, "Leave match");
    expect(document.activeElement).toBe(keep);
    expectInert(header(), "header");
    expectInert(board(), "board");
    expect(
      container.querySelector('[data-testid="abandon-confirm"]')!.closest("[inert]"),
    ).toBeNull();

    pressTab(confirm);
    expect(document.activeElement).toBe(keep);
    pressTab(keep, true);
    expect(document.activeElement).toBe(confirm);
    for (let index = 0; index < 3; index += 1) {
      pressTab(document.activeElement as HTMLElement);
      expect(dialog.contains(document.activeElement)).toBe(true);
    }

    act(() => {
      dialog.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(container.querySelector('[data-testid="abandon-confirm"]')).toBeNull();
    expectRestored(header(), "header");
    expectRestored(board(), "board");
    expect(document.activeElement).toBe(play);

    act(() => play.click());
    const reopened = container.querySelector<HTMLElement>('[data-testid="abandon-confirm"]')!;
    act(() => buttonByText(reopened, "Keep playing").click());
    expect(container.querySelector('[data-testid="abandon-confirm"]')).toBeNull();
    expect(document.activeElement).toBe(play);
  });

  it("closes the abandon confirmation on a backdrop click and returns focus to the deck select", () => {
    renderSession();
    act(() => buttonByText(container, "Keep hand").click());
    openSetup();
    const select = chooseDeck("p1", "garen");
    const dialog = container.querySelector<HTMLElement>('[data-testid="abandon-confirm"]')!;
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(document.activeElement).toBe(buttonByText(dialog, "Keep playing"));
    const backdrop = container.querySelector<HTMLElement>("[data-inline-confirm-backdrop]")!;
    act(() => backdrop.click());
    expect(container.querySelector('[data-testid="abandon-confirm"]')).toBeNull();
    expect(container.querySelector("#practice-setup")).not.toBeNull();
    expect(document.activeElement).toBe(select);
  });

  it("exposes the concede confirmation as a modal dialog, makes the header and board inert, traps focus and restores focus", () => {
    renderSession();
    const trigger = buttonByLabel(container, "Concede");
    act(() => trigger.click());
    const dialog = container.querySelector<HTMLElement>('[data-testid="concede-confirm"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-label")).toBe("Confirm concede");
    expect(dialog.textContent).toContain("Concede this game? Your opponent wins.");
    const keep = buttonByText(dialog, "Keep playing");
    const confirm = buttonByText(dialog, "Concede game");
    expect(document.activeElement).toBe(keep);
    expectInert(header(), "header");
    expectInert(board(), "board");

    pressTab(confirm);
    expect(document.activeElement).toBe(keep);
    pressTab(keep, true);
    expect(document.activeElement).toBe(confirm);
    for (let index = 0; index < 3; index += 1) {
      pressTab(document.activeElement as HTMLElement);
      expect(dialog.contains(document.activeElement)).toBe(true);
    }

    act(() => backdropClick());
    expect(container.querySelector('[data-testid="concede-confirm"]')).toBeNull();
    expectRestored(header(), "header");
    expectRestored(board(), "board");
    expect(document.activeElement).toBe(trigger);

    act(() => trigger.click());
    const reopened = container.querySelector<HTMLElement>('[data-testid="concede-confirm"]')!;
    act(() => {
      reopened.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(container.querySelector('[data-testid="concede-confirm"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

function backdropClick() {
  const backdrop = document.querySelector<HTMLElement>("[data-inline-confirm-backdrop]");
  expect(backdrop).not.toBeNull();
  backdrop!.click();
}
