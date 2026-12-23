// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import type { IntentInput } from "@/lib/sim/engine";
import { MatchTable } from "@/app/practice/match-table";
import { ShortcutsDialog } from "@/components/table/ShortcutsDialog";
import {
  SHORTCUTS,
  isEditableTarget,
  shortcutForEvent,
  type ShortcutKeyEvent,
} from "@/components/table/shortcuts";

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
  document.querySelectorAll('[data-testid="shortcuts-dialog"]').forEach((node) => node.remove());
});

type Scenario = Parameters<typeof createScenarioController>[0];

function render(
  scenario: Scenario,
  props: Partial<React.ComponentProps<typeof MatchTable>> = {},
): MatchController {
  const controller = createScenarioController(scenario);
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <MatchTable sourceLabel="Scenario" {...props} />
      </MatchProvider>,
    ),
  );
  return controller;
}

function press(
  key: string,
  init: KeyboardEventInit & { readonly keyCode?: number; readonly isComposing?: boolean } = {},
  target: EventTarget = document.body,
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  if (init.keyCode !== undefined) {
    Object.defineProperty(event, "keyCode", { configurable: true, value: init.keyCode });
  }
  if (init.isComposing !== undefined) {
    Object.defineProperty(event, "isComposing", { configurable: true, value: init.isComposing });
  }
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

const baseEvent: ShortcutKeyEvent = {
  key: " ",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
};

describe("shortcut registry (#1286)", () => {
  it("is one table with every shortcut in the issue order and labels", () => {
    expect(SHORTCUTS.map((entry) => entry.id)).toEqual([
      "main",
      "hold",
      "endTurn",
      "confirm",
      "option",
      "undo",
      "redo",
      "minimize",
      "help",
    ]);
    expect(new Set(SHORTCUTS.map((entry) => entry.keys)).size).toBe(SHORTCUTS.length);
    for (const entry of SHORTCUTS) {
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.label).not.toMatch(/[ãç]/);
    }
    expect(SHORTCUTS.find((entry) => entry.id === "main")?.keys).toBe("Space");
    expect(SHORTCUTS.find((entry) => entry.id === "endTurn")?.keys).toBe("E");
    expect(SHORTCUTS.find((entry) => entry.id === "confirm")?.keys).toBe("Enter");
  });

  it("resolves every key and ignores held keys, IME and extra modifiers", () => {
    expect(shortcutForEvent({ ...baseEvent, key: " " })).toEqual({ id: "main" });
    expect(shortcutForEvent({ ...baseEvent, key: "E" })).toEqual({ id: "endTurn" });
    expect(shortcutForEvent({ ...baseEvent, key: "Enter" })).toEqual({ id: "confirm" });
    expect(shortcutForEvent({ ...baseEvent, key: "1" })).toEqual({ id: "option", number: 1 });
    expect(shortcutForEvent({ ...baseEvent, key: "9" })).toEqual({ id: "option", number: 9 });
    expect(shortcutForEvent({ ...baseEvent, key: "0" })).toBeNull();
    expect(shortcutForEvent({ ...baseEvent, key: "z" })).toEqual({ id: "undo" });
    expect(shortcutForEvent({ ...baseEvent, key: "z", shiftKey: true })).toEqual({ id: "redo" });
    expect(shortcutForEvent({ ...baseEvent, key: "z", ctrlKey: true })).toEqual({ id: "undo" });
    expect(shortcutForEvent({ ...baseEvent, key: "z", metaKey: true })).toEqual({ id: "undo" });
    expect(shortcutForEvent({ ...baseEvent, key: "Z", shiftKey: true })).toEqual({ id: "redo" });
    expect(shortcutForEvent({ ...baseEvent, key: "Z", ctrlKey: true, shiftKey: true })).toEqual({
      id: "redo",
    });
    expect(shortcutForEvent({ ...baseEvent, key: "M" })).toEqual({ id: "minimize" });
    expect(shortcutForEvent({ ...baseEvent, key: "?", shiftKey: true })).toEqual({ id: "help" });

    expect(shortcutForEvent({ ...baseEvent, key: " ", repeat: true })).toBeNull();
    expect(shortcutForEvent({ ...baseEvent, key: " ", isComposing: true })).toBeNull();
    expect(shortcutForEvent({ ...baseEvent, key: " ", keyCode: 229 })).toBeNull();
    expect(shortcutForEvent({ ...baseEvent, key: " ", altKey: true })).toBeNull();
    expect(shortcutForEvent({ ...baseEvent, key: "e", ctrlKey: true })).toBeNull();
    expect(shortcutForEvent({ ...baseEvent, key: "1", metaKey: true })).toBeNull();
    expect(shortcutForEvent({ ...baseEvent, key: "z", altKey: true })).toBeNull();
    expect(shortcutForEvent({ ...baseEvent, key: "y" })).toBeNull();
  });

  it("recognises editable fields as targets with their own keys", () => {
    const input = document.createElement("input");
    const number = document.createElement("input");
    number.type = "number";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    const radio = document.createElement("input");
    radio.type = "radio";
    const area = document.createElement("textarea");
    const select = document.createElement("select");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    const button = document.createElement("button");
    const all = [input, number, checkbox, radio, area, select, editable, button];
    for (const element of all) document.body.appendChild(element);
    expect(isEditableTarget(input)).toBe(true);
    expect(isEditableTarget(number)).toBe(true);
    expect(isEditableTarget(area)).toBe(true);
    expect(isEditableTarget(select)).toBe(true);
    expect(isEditableTarget(editable)).toBe(true);
    expect(isEditableTarget(checkbox)).toBe(false);
    expect(isEditableTarget(radio)).toBe(false);
    expect(isEditableTarget(button)).toBe(false);
    for (const element of all) element.remove();
  });
});

describe("key hints in the buttons (#1286)", () => {
  it("shows Space on Resolve/Pass Focus and E on End Turn, never text in the button", () => {
    render("spell-on-chain");
    const action = container.querySelector<HTMLButtonElement>('[data-testid="chain-action"]')!;
    expect(action.textContent).toBe("Resolve");
    expect(action.getAttribute("aria-keyshortcuts")).toBe("Space");
    const key = action.querySelector<HTMLElement>("[data-shortcut-key]")!;
    expect(key.tagName).toBe("KBD");
    expect(key.dataset.key).toBe("Space");
    expect(key.getAttribute("aria-hidden")).toBe("true");
    expect(key.textContent).toBe("");

    act(() => root.unmount());
    root = createRoot(container);
    render("main-phase");
    const end = container.querySelector<HTMLButtonElement>('[data-testid="chain-action"]')!;
    expect(end.textContent).toBe("End Turn");
    expect(end.getAttribute("aria-keyshortcuts")).toBe("E");
    expect(end.querySelector<HTMLElement>("[data-shortcut-key]")?.dataset.key).toBe("E");
  });

  it("numbers Yes = 1, No = 2 and puts Enter on Confirm", () => {
    render("decision-yes-no");
    const yes = document.querySelector<HTMLButtonElement>('[data-shortcut-option="1"]')!;
    const no = document.querySelector<HTMLButtonElement>('[data-shortcut-option="2"]')!;
    expect(yes.textContent).toBe("Yes");
    expect(no.textContent).toBe("No");
    expect(yes.querySelector<HTMLElement>("[data-shortcut-key]")?.dataset.key).toBe("1");
    expect(no.querySelector<HTMLElement>("[data-shortcut-key]")?.dataset.key).toBe("2");

    act(() => root.unmount());
    root = createRoot(container);
    render("decision-choose-objects");
    const confirm = document.querySelector<HTMLButtonElement>('[data-shortcut="confirm"]')!;
    expect(confirm.textContent).toBe("Confirm");
    expect(confirm.getAttribute("aria-keyshortcuts")).toBe("Enter");
    expect(confirm.querySelector<HTMLElement>("[data-shortcut-key]")?.dataset.key).toBe("Enter");
  });

  it("keeps Undo and Redo shortcuts in title, aria-keyshortcuts and the ? list without widening the header", () => {
    render("main-phase");
    const undo = container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!;
    const redo = container.querySelector<HTMLButtonElement>('button[aria-label="Redo"]')!;
    expect(undo.textContent).toBe("Undo");
    expect(undo.getAttribute("title")).toContain("Z");
    expect(undo.getAttribute("aria-keyshortcuts")).toContain("Z");
    expect(undo.querySelector("[data-shortcut-key]")).toBeNull();
    expect(redo.textContent).toBe("Redo");
    expect(redo.getAttribute("title")).toContain("Shift+Z");
    expect(redo.getAttribute("aria-keyshortcuts")).toContain("Shift+Z");
    expect(redo.querySelector("[data-shortcut-key]")).toBeNull();
  });
});

describe("single listener in the match (#1286)", () => {
  it("Space resolves the main action and never ends the turn", () => {
    const controller = render("spell-on-chain");
    expect(controller.getState().chain.items.length).toBeGreaterThan(0);
    const seqBefore = controller.getState().seq;
    press(" ");
    expect(controller.getState().seq).toBeGreaterThan(seqBefore);

    act(() => root.unmount());
    root = createRoot(container);
    const main = render("main-phase");
    const turnSeq = main.getState().seq;
    press(" ");
    expect(main.getState().seq).toBe(turnSeq);
    expect(main.getState().turn.turnPlayer).toBe("p1");
    const e = press("e");
    expect(e.defaultPrevented).toBe(true);
    expect(main.getState().turn.turnPlayer).toBe("p2");
  });

  it("Space and E do nothing when there is no legal action (End Turn disabled or waiting)", () => {
    const controller = render("opponent-turn", {
      prefs: { autoSwitch: false, reveal: false, skipBotDelay: false },
    });
    const turnSeq = controller.getState().seq;
    press(" ");
    press("e");
    expect(controller.getState().seq).toBe(turnSeq);
  });

  it("1 chooses an option, 2 picks No, and Enter confirms an enabled Confirm", () => {
    const yes = render("decision-yes-no");
    press("1");
    expect(yes.getState().pendingDecision).toBeNull();
    expect(yes.getLog().at(-1)?.intent).toMatchObject({ type: "decide", answer: true });

    act(() => root.unmount());
    root = createRoot(container);
    const no = render("decision-yes-no");
    press("2");
    expect(no.getState().pendingDecision).toBeNull();
    expect(no.getLog().at(-1)?.intent).toMatchObject({ type: "decide", answer: false });

    act(() => root.unmount());
    root = createRoot(container);
    const confirm = render("decision-choose-objects");
    press("Enter");
    expect(confirm.getState().pendingDecision).toBeNull();
    expect(confirm.getLog().at(-1)?.intent).toMatchObject({ type: "decide", answer: [] });
  });

  it("ignores held keys, IME composition, text fields and window blur-less modifiers", () => {
    const controller = render("spell-on-chain");
    const seq = controller.getState().seq;
    press(" ", { repeat: true });
    press(" ", { isComposing: true });
    press(" ", { keyCode: 229 });
    expect(controller.getState().seq).toBe(seq);

    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    press(" ", {}, input);
    expect(controller.getState().seq).toBe(seq);
    input.remove();

    act(() => root.unmount());
    root = createRoot(container);
    const main = render("main-phase");
    const before = main.getState().turn.turnPlayer;
    press("e", { ctrlKey: true });
    press("e", { metaKey: true });
    press("e", { altKey: true });
    expect(main.getState().turn.turnPlayer).toBe(before);
  });

  it("does nothing behind Setup, a modal dialog or a focused button", () => {
    const controller = render("main-phase");
    const before = controller.getState().turn.turnPlayer;
    act(() => container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!.click());
    press("e");
    expect(controller.getState().turn.turnPlayer).toBe(before);
    act(() => container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!.click());

    const modal = document.createElement("div");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    document.body.appendChild(modal);
    press("e");
    press(" ");
    press("1");
    expect(controller.getState().turn.turnPlayer).toBe(before);
    modal.remove();

    const action = container.querySelector<HTMLButtonElement>('[data-testid="chain-action"]')!;
    action.focus();
    const beforeSeq = controller.getState().seq;
    const space = press(" ", {}, action);
    expect(space.defaultPrevented).toBe(true);
    expect(controller.getState().turn.turnPlayer).toBe(before);
    expect(controller.getState().seq).toBe(beforeSeq);
  });

  it("moves Z/Shift+Z/Ctrl+Z to the single listener and undoes once, even with a button focused", () => {
    const controller = render("main-three-runes");
    const plays = controller
      .legalIntents("p2")
      .filter(
        (intent): intent is Extract<IntentInput, { type: "playCard" }> =>
          intent.type === "playCard",
      )
      .filter(
        (intent, index, all) => all.findIndex((other) => other.cardId === intent.cardId) === index,
      );
    expect(plays.length).toBeGreaterThan(0);
    act(() => {
      expect(controller.dispatch(plays[0]!).ok).toBe(true);
    });
    act(() => {
      expect(controller.dispatch({ type: "endTurn", seat: "p2" }).ok).toBe(true);
    });
    const position = () => container.querySelector('[data-testid="history-position"]')?.textContent;
    expect(position()).toBe("2 / 2");
    const seqAfterTwo = controller.getState().seq;

    press("z");
    expect(position()).toBe("1 / 2");
    expect(controller.getState().seq).not.toBe(seqAfterTwo);
    press("Z", { shiftKey: true });
    expect(position()).toBe("2 / 2");
    expect(controller.getState().seq).toBe(seqAfterTwo);

    press("z", { metaKey: true });
    expect(position()).toBe("1 / 2");
    press("Z", { ctrlKey: true, shiftKey: true });
    expect(position()).toBe("2 / 2");

    const action = container.querySelector<HTMLButtonElement>('[data-testid="chain-action"]');
    if (action !== null) {
      action.focus();
      press("z");
      expect(position()).toBe("1 / 2");
    }
  });

  it("keeps Ctrl/Cmd+Z live behind an aria-modal window while plain Z stays blocked there", () => {
    const controller = render("main-three-runes");
    const plays = controller
      .legalIntents("p2")
      .filter(
        (intent): intent is Extract<IntentInput, { type: "playCard" }> =>
          intent.type === "playCard",
      )
      .filter(
        (intent, index, all) => all.findIndex((other) => other.cardId === intent.cardId) === index,
      );
    act(() => {
      expect(controller.dispatch(plays[0]!).ok).toBe(true);
    });
    act(() => {
      expect(controller.dispatch({ type: "endTurn", seat: "p2" }).ok).toBe(true);
    });
    const position = () => container.querySelector('[data-testid="history-position"]')?.textContent;
    expect(position()).toBe("2 / 2");
    const modal = document.createElement("div");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    document.body.appendChild(modal);
    press("z");
    expect(position()).toBe("2 / 2");
    press("z", { ctrlKey: true });
    expect(position()).toBe("1 / 2");
    press("Z", { ctrlKey: true, shiftKey: true });
    expect(position()).toBe("2 / 2");
    modal.remove();
  });

  it("keeps Undo off where its button does not exist (online non-practice)", () => {
    const controller = render("main-three-runes", { undoEnabled: false });
    const plays = controller
      .legalIntents("p2")
      .filter(
        (intent): intent is Extract<IntentInput, { type: "playCard" }> =>
          intent.type === "playCard",
      );
    act(() => {
      expect(controller.dispatch(plays[0]!).ok).toBe(true);
    });
    const seq = controller.getState().seq;
    press("z");
    expect(controller.getState().seq).toBe(seq);
    expect(controller.canUndo()).toBe(true);
    expect(container.querySelector('[data-testid="undo-redo"]')).toBeNull();
  });

  it("M minimizes and reopens the open Decision", () => {
    render("decision-yes-no");
    expect(document.querySelector('[data-testid="decision-layer"]')).not.toBeNull();
    press("m");
    expect(document.querySelector('[data-testid="decision-layer"]')).toBeNull();
    expect(document.querySelector('[data-testid="decision"]')?.getAttribute("data-collapsed")).toBe(
      "true",
    );
    press("m");
    expect(document.querySelector('[data-testid="decision-layer"]')).not.toBeNull();
  });

  it("? opens the shortcut list from the same table, blocks game keys, and closes with ? or Escape", () => {
    const controller = render("main-phase");
    const before = controller.getState().turn.turnPlayer;
    press("?", { shiftKey: true });
    const dialog = document.querySelector<HTMLElement>('[data-testid="shortcuts-dialog"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const rows = [...dialog.querySelectorAll<HTMLElement>("[data-shortcut-row]")];
    // #1296: Hold is listed only where Auto resolve exists (vs the bot).
    const listed = SHORTCUTS.filter((entry) => entry.id !== "hold");
    expect(rows).toHaveLength(listed.length);
    for (const entry of listed) {
      const row = dialog.querySelector<HTMLElement>(`[data-shortcut-row="${entry.id}"]`)!;
      expect(row.textContent).toContain(entry.keys);
      expect(row.textContent).toContain(entry.label);
    }
    press("e");
    expect(controller.getState().turn.turnPlayer).toBe(before);
    press("?", { shiftKey: true });
    expect(document.querySelector('[data-testid="shortcuts-dialog"]')).toBeNull();

    press("?", { shiftKey: true });
    expect(document.querySelector('[data-testid="shortcuts-dialog"]')).not.toBeNull();
    press("Escape");
    expect(document.querySelector('[data-testid="shortcuts-dialog"]')).toBeNull();
  });

  it("renders the shortcut dialog with a Close control", () => {
    act(() => root.render(<ShortcutsDialog onClose={() => undefined} />));
    const dialog = document.querySelector<HTMLElement>('[data-testid="shortcuts-dialog"]')!;
    expect(dialog.textContent).toContain("Keyboard shortcuts");
    const keyCount = SHORTCUTS.reduce((count, entry) => count + entry.keys.split(" or ").length, 0);
    expect(dialog.querySelectorAll("kbd")).toHaveLength(keyCount);
  });
});
