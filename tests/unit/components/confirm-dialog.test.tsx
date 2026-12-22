// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConfirmDialog } from "@/components/ConfirmDialog";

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

function Harness({ removeTrigger = false }: { readonly removeTrigger?: boolean }) {
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  return (
    <>
      {removeTrigger && confirmed ? null : (
        <button type="button" data-testid="trigger" onClick={() => setOpen(true)}>
          Reset
        </button>
      )}
      {open ? (
        <ConfirmDialog
          title="Reset?"
          confirmLabel="Reset"
          cancelTestId="cancel"
          confirmTestId="confirm"
          onCancel={() => setOpen(false)}
          onConfirm={() => {
            setConfirmed(true);
            setOpen(false);
          }}
        >
          <p>Body</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;

function open(removeTrigger = false) {
  act(() => root.render(<Harness removeTrigger={removeTrigger} />));
  const trigger = byTestId("trigger");
  act(() => {
    trigger.focus();
    trigger.click();
  });
  expect(document.activeElement).toBe(byTestId("cancel"));
  return trigger;
}

const dialog = () => document.querySelector('[role="dialog"]');

describe("ConfirmDialog devolve o foco ao gatilho (#1183)", () => {
  it("after Escape", () => {
    const trigger = open();
    act(() => {
      byTestId("cancel").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("after Cancel", () => {
    const trigger = open();
    act(() => byTestId("cancel").click());
    expect(document.activeElement).toBe(trigger);
  });

  it("after Confirm", () => {
    const trigger = open();
    act(() => byTestId("confirm").click());
    expect(document.activeElement).toBe(trigger);
  });

  it("after a backdrop press, cancelling the browser's default focus move", () => {
    const trigger = open();
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    act(() => {
      dialog()!.parentElement!.dispatchEvent(press);
    });
    expect(press.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it("does nothing when the trigger is gone", () => {
    const trigger = open(true);
    act(() => byTestId("confirm").click());
    expect(trigger.isConnected).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });
});
