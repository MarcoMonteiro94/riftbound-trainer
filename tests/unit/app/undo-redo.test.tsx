// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController } from "@/lib/sim/client";
import type { IntentInput } from "@/lib/sim/engine";
import { shortcutAction, UndoRedoControls } from "@/app/practice/undo-redo";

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

function mount(enabled?: boolean) {
  const controller = createScenarioController("main-three-runes");
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <UndoRedoControls enabled={enabled} />
        <input data-testid="field" />
      </MatchProvider>,
    ),
  );
  return controller;
}

const button = (name: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === name)!;

/** The first legal playCard intents for p2 (the viewer), one per distinct card. */
function plays(controller: ReturnType<typeof mount>): IntentInput[] {
  const found = new Map<string, IntentInput>();
  for (const intent of controller.legalIntents("p2")) {
    if (intent.type === "playCard" && !found.has(intent.cardId)) found.set(intent.cardId, intent);
  }
  return [...found.values()];
}

function key(init: KeyboardEventInit, target: EventTarget = window) {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

describe("shortcutAction", () => {
  const base = { key: "z", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false };
  it("maps Ctrl/Cmd+Z to undo and with Shift to redo", () => {
    expect(shortcutAction(base)).toBe("undo");
    expect(shortcutAction({ ...base, ctrlKey: false, metaKey: true })).toBe("undo");
    expect(shortcutAction({ ...base, shiftKey: true, key: "Z" })).toBe("redo");
  });
  it("ignores other keys and combinations", () => {
    expect(shortcutAction({ ...base, ctrlKey: false })).toBeNull();
    expect(shortcutAction({ ...base, key: "y" })).toBeNull();
    expect(shortcutAction({ ...base, altKey: true })).toBeNull();
  });
});

describe("UndoRedoControls", () => {
  it("starts with both buttons disabled and shows the empty history position", () => {
    mount();
    expect(button("Undo").disabled).toBe(true);
    expect(button("Redo").disabled).toBe(true);
    expect(container.querySelector('[data-testid="history-position"]')?.textContent).toBe("0 / 0");
  });

  it("shows the step position and opens a keyboard-focusable timeline that rewinds and advances", () => {
    const controller = mount();
    act(() => {
      expect(controller.dispatch(plays(controller)[0]!).ok).toBe(true);
    });
    act(() => {
      expect(controller.dispatch({ type: "endTurn", seat: "p2" }).ok).toBe(true);
    });
    const position = () => container.querySelector('[data-testid="history-position"]')?.textContent;
    expect(position()).toBe("2 / 2");
    const toggle = container.querySelector<HTMLButtonElement>('[data-testid="history-toggle"]')!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    act(() => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const timeline = container.querySelector('[data-testid="history-timeline"]')!;
    const steps = [...timeline.querySelectorAll<HTMLButtonElement>("[data-step-index]")];
    expect(steps).toHaveLength(2);
    expect(steps[1]!.getAttribute("aria-current")).toBe("step");
    expect(document.activeElement).toBe(steps[1]);
    expect(steps[1]!.textContent).toContain("Turn");

    const seqBefore = controller.getState().seq;
    act(() => steps[0]!.click());
    expect(controller.getState().seq).not.toBe(seqBefore);
    expect(position()).toBe("1 / 2");
    expect(timeline.querySelector("[data-step-index='0']")?.getAttribute("aria-current")).toBe(
      "step",
    );
    expect(
      timeline.querySelector("[data-step-index='1']")?.getAttribute("aria-current"),
    ).toBeNull();
    expect(button("Redo").disabled).toBe(false);

    act(() => timeline.querySelector<HTMLButtonElement>("[data-step-index='1']")!.click());
    expect(position()).toBe("2 / 2");
    act(() => {
      timeline.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector('[data-testid="history-timeline"]')).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });

  it("undo puts the unit back in hand with the runes ready; redo replays it", () => {
    const controller = mount();
    const [play] = plays(controller);
    const handBefore = [...controller.getView("p2").players.p2.hand];
    const stateBefore = controller.getState();
    act(() => {
      expect(controller.dispatch(play!).ok).toBe(true);
    });
    expect(button("Undo").disabled).toBe(false);
    expect(controller.getView("p2").players.p2.hand).toHaveLength(handBefore.length - 1);

    act(() => button("Undo").click());
    expect(controller.getView("p2").players.p2.hand).toEqual(handBefore);
    expect(controller.getState().seq).toBe(stateBefore.seq);
    expect(button("Undo").disabled).toBe(true);
    expect(button("Redo").disabled).toBe(false);

    act(() => button("Redo").click());
    expect(controller.getView("p2").players.p2.hand).toHaveLength(handBefore.length - 1);
    expect(button("Redo").disabled).toBe(true);
  });

  it("playing another card after an undo drops the redo branch", () => {
    const controller = mount();
    const options = plays(controller);
    expect(options.length).toBeGreaterThan(0);
    act(() => void controller.dispatch(options[0]!));
    act(() => button("Undo").click());
    expect(button("Redo").disabled).toBe(false);
    act(() => void controller.dispatch(options[options.length - 1]!));
    expect(button("Redo").disabled).toBe(true);
    expect(button("Undo").disabled).toBe(false);
  });

  it("Ctrl+Z undoes and Ctrl+Shift+Z redoes", () => {
    const controller = mount();
    const seq = controller.getState().seq;
    act(() => void controller.dispatch(plays(controller)[0]!));
    const played = controller.getState().seq;
    const undone = key({ key: "z", ctrlKey: true });
    expect(undone.defaultPrevented).toBe(true);
    expect(controller.getState().seq).toBe(seq);
    key({ key: "Z", ctrlKey: true, shiftKey: true });
    expect(controller.getState().seq).toBe(played);
    // Cmd (Mac) works the same.
    key({ key: "z", metaKey: true });
    expect(controller.getState().seq).toBe(seq);
  });

  it("leaves the shortcut to a text field", () => {
    const controller = mount();
    act(() => void controller.dispatch(plays(controller)[0]!));
    const field = container.querySelector<HTMLInputElement>('[data-testid="field"]')!;
    const event = key({ key: "z", ctrlKey: true }, field);
    expect(event.defaultPrevented).toBe(false);
    expect(controller.canUndo()).toBe(true);
  });

  it("does nothing on the shortcut when there is nothing to undo", () => {
    const controller = mount();
    key({ key: "z", ctrlKey: true });
    key({ key: "z", ctrlKey: true, shiftKey: true });
    expect(controller.canUndo()).toBe(false);
    expect(controller.canRedo()).toBe(false);
  });

  it("outside practice mode shows nothing and binds no shortcut", () => {
    const controller = mount(false);
    expect(container.querySelector('[data-testid="undo-redo"]')).toBeNull();
    act(() => void controller.dispatch(plays(controller)[0]!));
    const event = key({ key: "z", ctrlKey: true });
    expect(event.defaultPrevented).toBe(false);
    expect(controller.canUndo()).toBe(true);
  });
});
