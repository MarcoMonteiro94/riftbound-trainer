// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { MatchTable } from "@/app/practice/match-table";
import { PracticeSession } from "@/app/practice/practice-session";
import { createPracticeController } from "@/app/practice/practice-params";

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

function renderTable() {
  const controller = createPracticeController({ kind: "scenario", id: "main-three-runes" });
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <MatchTable sourceLabel="Scenario" />
      </MatchProvider>,
    ),
  );
}

function openSetup() {
  const toggle = container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!;
  act(() => {
    toggle.focus();
    toggle.click();
  });
  return toggle;
}

const dialog = () => container.querySelector<HTMLElement>("#practice-setup");
const closeButton = () => container.querySelector<HTMLButtonElement>("#practice-setup button")!;
const header = () => container.querySelector<HTMLElement>('header[data-testid="match-header"]')!;
const body = () => container.querySelector<HTMLElement>('[data-area="field"]')!.parentElement!;

describe("Setup sheet stacking and modal behavior (#1041)", () => {
  it("renders the setup dialog as a top-level overlay of the table, not inside the board body", () => {
    renderTable();
    openSetup();
    const sheet = dialog()!;
    expect(sheet).not.toBeNull();
    expect(sheet.closest('[data-area="field"]')).toBeNull();
    const overlay = sheet.parentElement!;
    expect(overlay.closest('[data-area="field"]')).toBeNull();
    expect(overlay.closest('[data-area="panel"]')).toBeNull();
    expect(overlay.parentElement).toBe(container.querySelector('[data-testid="match-table"]'));
    expect(overlay.className).toMatch(/drawerBackdrop/);
    expect(overlay.getAttribute("data-testid")).toBe("setup-backdrop");
  });

  it("exposes a labelled modal dialog and focuses Close setup on open", () => {
    renderTable();
    openSetup();
    const sheet = dialog()!;
    expect(sheet.getAttribute("role")).toBe("dialog");
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    expect(sheet.getAttribute("aria-labelledby")).toBe("practice-setup-title");
    expect(container.querySelector("#practice-setup-title")?.textContent).toBe("Setup");
    expect(closeButton().textContent).toBe("Close setup");
    expect(document.activeElement).toBe(closeButton());
  });

  it("makes the board chrome inert and hidden from assistive tech while open, and restores it on close", () => {
    renderTable();
    openSetup();
    const elements = [
      header(),
      body(),
      container.querySelector<HTMLElement>('[data-testid="board-rail"]')!,
      container.querySelector<HTMLElement>('[data-testid="board-icons"]')!,
      container.querySelector<HTMLElement>('[data-testid="match-toasts"]')!,
    ];
    for (const element of elements) {
      expect(element.hasAttribute("inert"), element.dataset.testid ?? element.tagName).toBe(true);
      expect(element.getAttribute("aria-hidden")).toBe("true");
    }
    expect(dialog()!.hasAttribute("inert")).toBe(false);
    expect(dialog()!.getAttribute("aria-hidden")).toBeNull();

    act(() => closeButton().click());
    expect(dialog()).toBeNull();
    for (const element of elements) {
      expect(element.hasAttribute("inert"), element.dataset.testid ?? element.tagName).toBe(false);
      expect(element.getAttribute("aria-hidden")).toBeNull();
    }
  });

  it("closes with Escape and returns focus to the opener", () => {
    renderTable();
    const toggle = openSetup();
    expect(document.activeElement).toBe(closeButton());
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });

  it("closes when the backdrop is pressed but not when the sheet itself is pressed", () => {
    renderTable();
    openSetup();
    const sheet = dialog()!;
    act(() => {
      sheet.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(dialog()).not.toBeNull();
    const backdrop = container.querySelector<HTMLElement>('[data-testid="setup-backdrop"]')!;
    act(() => {
      backdrop.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(dialog()).toBeNull();
  });

  it("traps Tab inside the setup sheet", () => {
    renderTable();
    openSetup();
    const sheet = dialog()!;
    const focusable = [
      ...sheet.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ];
    expect(focusable.length).toBeGreaterThan(1);
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    last.focus();
    act(() => {
      sheet.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
      );
    });
    expect(document.activeElement).toBe(first);
    first.focus();
    act(() => {
      sheet.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(document.activeElement).toBe(last);
  });

  it("keeps the abandon confirmation usable above the open setup sheet", () => {
    const onDecksChange = vi.fn();
    act(() =>
      root.render(
        <PracticeSession
          setup={{ kind: "seed", seed: 1, vs: "hotseat" }}
          onNewGame={() => undefined}
          onDecksChange={onDecksChange}
        />,
      ),
    );
    const toggle = container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!;
    act(() => toggle.click());
    const select = container.querySelector<HTMLSelectElement>("#practice-deck-p1")!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
      setter.call(select, "garen");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const confirm = container.querySelector<HTMLElement>('[data-testid="abandon-confirm"]')!;
    expect(confirm).not.toBeNull();
    expect(confirm.hasAttribute("inert")).toBe(false);
    expect(confirm.getAttribute("aria-hidden")).toBeNull();
    expect(confirm.closest("[inert]")).toBeNull();
    expect(document.activeElement?.textContent).toBe("Keep playing");
  });

  it("closes the header menu when setup opens", () => {
    renderTable();
    const menu = container.querySelector<HTMLButtonElement>('[data-testid="match-menu-toggle"]')!;
    act(() => menu.click());
    expect(menu.getAttribute("aria-expanded")).toBe("true");
    const toggle = container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!;
    act(() => toggle.click());
    expect(menu.getAttribute("aria-expanded")).toBe("false");
  });
});
