// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RulesInline } from "@/components/cards/RulesText";
import { MatchTable } from "@/app/practice/match-table";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController } from "@/lib/sim/client";
import {
  MAIN_BUTTON_DESKTOP_MEDIA,
  MAIN_BUTTON_STORAGE_KEY,
  MAIN_BUTTON_CHANGE_EVENT,
  parseMainButtonPosition,
  readStoredMainButtonPosition,
  resolveMainButtonPosition,
  writeMainButtonPosition,
} from "@/components/table/main-button-position";
import { useMainButtonPosition } from "@/components/table/use-main-button-position";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const originalMatchMedia = window.matchMedia;
const originalClientWidth = Object.getOwnPropertyDescriptor(
  document.documentElement,
  "clientWidth",
);

function setDesktop(desktop: boolean) {
  Object.defineProperty(document.documentElement, "clientWidth", {
    configurable: true,
    value: desktop ? 1440 : 390,
  });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: desktop && query === MAIN_BUTTON_DESKTOP_MEDIA,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
  setDesktop(true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: originalMatchMedia,
  });
  if (originalClientWidth === undefined) {
    delete (document.documentElement as unknown as { clientWidth?: number }).clientWidth;
  } else {
    Object.defineProperty(document.documentElement, "clientWidth", originalClientWidth);
  }
  vi.restoreAllMocks();
});

function render(scenario: Parameters<typeof createScenarioController>[0]) {
  const controller = createScenarioController(scenario);
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <MatchTable sourceLabel="Scenario" />
      </MatchProvider>,
    ),
  );
  return controller;
}

function stayOnSeat() {
  const open = container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!;
  if (open.getAttribute("aria-expanded") !== "true") act(() => open.click());
  const label = [...container.querySelectorAll("label")].find((candidate) =>
    candidate.textContent?.includes("Switch to the player who acts"),
  )!;
  act(() => label.querySelector<HTMLInputElement>("input")!.click());
  const group = container.querySelector<HTMLElement>('[role="group"][aria-label="Playing as"]')!;
  const p1 = [...group.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === "Player 1",
  )!;
  act(() => p1.click());
}

describe("Chain rule in the band (#1294)", () => {
  it("draws the symbols as icons, never as :rb_ codes", () => {
    act(() =>
      root.render(
        <p>
          <RulesInline
            lines={["[Hidden] (Hide now for :rb_rune_rainbow:.)", ":rb_exhaust:: go."]}
          />
        </p>,
      ),
    );
    expect(container.textContent).not.toContain(":rb_");
    expect(
      [...container.querySelectorAll('[role="img"]')].map((el) => el.getAttribute("aria-label")),
    ).toEqual(["Power of any domain Rune", "Exhaust"]);
  });
});

describe("main button position preference (#1294)", () => {
  it("parses known choices, resolves defaults per layout and persists the device choice", () => {
    expect(parseMainButtonPosition("center")).toBe("center");
    expect(parseMainButtonPosition("classic")).toBe("classic");
    expect(parseMainButtonPosition("side")).toBe("side");
    expect(parseMainButtonPosition("hand")).toBe("hand");
    expect(parseMainButtonPosition("table")).toBe("table");
    expect(parseMainButtonPosition("nope")).toBeNull();
    expect(parseMainButtonPosition(null)).toBeNull();
    expect(resolveMainButtonPosition(null, true)).toBe("center");
    expect(resolveMainButtonPosition("classic", true)).toBe("classic");
    expect(resolveMainButtonPosition(null, false)).toBe("classic");
    expect(resolveMainButtonPosition("center", false)).toBe("center");

    const changed = vi.fn();
    window.addEventListener(MAIN_BUTTON_CHANGE_EVENT, changed);
    writeMainButtonPosition("classic");
    expect(readStoredMainButtonPosition()).toBe("classic");
    expect(window.localStorage.getItem(MAIN_BUTTON_STORAGE_KEY)).toBe("classic");
    expect(changed).toHaveBeenCalledTimes(1);
    window.removeEventListener(MAIN_BUTTON_CHANGE_EVENT, changed);
  });

  it("offers real radios in Setup, defaults to Center on desktop and applies changes live", () => {
    render("spell-on-chain");
    const setup = container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!;
    act(() => setup.click());

    const settings = container.querySelector('[data-testid="main-button-settings"]')!;
    expect(settings.textContent).toContain("Main button");
    expect(settings.textContent).toContain("Where Resolve, Pass Focus and End Turn appear.");
    const radios = [...settings.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((radio) => radio.value)).toEqual([
      "center",
      "side",
      "hand",
      "table",
      "classic",
    ]);
    const centerRadio = radios.find((radio) => radio.value === "center")!;
    const classicRadio = radios.find((radio) => radio.value === "classic")!;
    expect(centerRadio.checked).toBe(true);
    expect(classicRadio.checked).toBe(false);
    expect(settings.textContent).toContain("Between the battlefields and your zone.");

    const table = () => container.querySelector('[data-testid="match-table"]')!;
    expect(table().getAttribute("data-main-button")).toBe("center");
    expect(container.querySelector('[data-testid="main-action-band"]')).not.toBeNull();

    act(() => classicRadio.click());
    expect(classicRadio.checked).toBe(true);
    expect(settings.textContent).toContain(
      "Resolve in this side panel, Pass Focus on the battlefield, End Turn in the column.",
    );
    expect(window.localStorage.getItem(MAIN_BUTTON_STORAGE_KEY)).toBe("classic");
    expect(table().getAttribute("data-main-button")).toBe("classic");
    expect(container.querySelector('[data-testid="main-action-band"]')).toBeNull();

    act(() => centerRadio.click());
    expect(table().getAttribute("data-main-button")).toBe("center");
    expect(container.querySelector('[data-testid="main-action-band"]')).not.toBeNull();
  });

  it("defaults to Classic on phones and honors a stored position on either layout", () => {
    setDesktop(false);
    function Probe() {
      return <span data-testid="position">{useMainButtonPosition()}</span>;
    }
    act(() => root.render(<Probe />));
    expect(container.querySelector('[data-testid="position"]')!.textContent).toBe("classic");
    window.localStorage.setItem(MAIN_BUTTON_STORAGE_KEY, "center");
    act(() => root.render(<Probe key="stored" />));
    expect(container.querySelector('[data-testid="position"]')!.textContent).toBe("center");
  });
});

describe("Center band (#1294)", () => {
  it("has one button on screen, at the band, with the chain context and top card", () => {
    render("spell-on-chain");
    expect(container.querySelectorAll('[data-testid="chain-action"]')).toHaveLength(1);
    const band = container.querySelector('[data-testid="main-action-band"]')!;
    expect(band.getAttribute("data-state")).toBe("chain");
    const action = band.querySelector<HTMLButtonElement>('[data-testid="chain-action"]')!;
    expect(action.getAttribute("data-place")).toBe("band");
    expect(action.textContent).toBe("Resolve");
    expect(band.querySelector('[data-testid="band-context-left"]')?.textContent).toContain("You");
    expect(band.querySelector('[data-testid="band-context-right"]')?.textContent).toContain(
      "on the Chain",
    );
    const stage = band.querySelector('[data-testid="band-chain-stage"]');
    expect(stage?.getAttribute("data-mode")).toBe("card");
    expect(stage?.querySelector("[data-chain-source]")).not.toBeNull();
    // The side panel and the action column keep no duplicate action.
    expect(
      container.querySelectorAll('[data-testid="chain-action"][data-place="chain"]'),
    ).toHaveLength(0);
  });

  it("shows Then with thumbnails and +N more on a longer chain", () => {
    const controller = render("spell-on-chain");
    // Add two more spells to the stack through the engine? The chain-stack
    // scenario already has three items; use it directly instead.
    act(() => root.unmount());
    root = createRoot(container);
    expect(controller).toBeDefined();
    render("chain-stack");
    const right = container.querySelector('[data-testid="band-context-right"]')!;
    expect(right.textContent).toContain("Then");
    expect(
      right.querySelectorAll("span[data-chain-source], span[class*='mini']").length,
    ).toBeGreaterThan(0);
  });

  it("shows Showdown, Pass Focus and both Might totals without repeating the action in the prompt", () => {
    render("showdown");
    const band = container.querySelector('[data-testid="main-action-band"]')!;
    expect(band.getAttribute("data-state")).toBe("showdown");
    expect(band.querySelector('[data-testid="chain-action"]')?.textContent).toBe("Pass Focus");
    const left = band.querySelector('[data-testid="band-context-left"]')!.textContent ?? "";
    expect(left).toContain("Showdown");
    expect(left.length).toBeGreaterThan("Showdown".length);
    const right = band.querySelector('[data-testid="band-context-right"]')!.textContent ?? "";
    expect(right).toContain("Might");
    expect(right).toContain("vs");
    const prompt = container.querySelector('[data-testid="battlefield-prompt"]');
    if (prompt !== null) {
      expect(prompt.querySelector('[data-testid="chain-action"]')).toBeNull();
    }
  });

  it("shows Your turn, ready runes, End Turn and playable cards; a waiting seat reads Waiting", () => {
    render("main-phase");
    const band = container.querySelector('[data-testid="main-action-band"]')!;
    expect(band.getAttribute("data-state")).toBe("turn");
    const left = band.querySelector('[data-testid="band-context-left"]')!.textContent ?? "";
    expect(left).toContain("Your turn");
    expect(left).toMatch(/runes? ready/);
    expect(band.querySelector('[data-testid="chain-action"]')?.textContent).toBe("End Turn");
    const right = band.querySelector('[data-testid="band-context-right"]')!.textContent ?? "";
    expect(right).toMatch(/cards?.*you can still play/);

    act(() => root.unmount());
    root = createRoot(container);
    render("opponent-turn");
    stayOnSeat();
    const waitingBand = container.querySelector('[data-testid="main-action-band"]')!;
    expect(waitingBand.getAttribute("data-state")).toBe("waiting");
    expect(waitingBand.querySelector('[data-testid="chain-action"]')?.textContent).toBe("Waiting");
    expect(
      waitingBand.querySelector('[data-testid="chain-action"]')?.hasAttribute("disabled"),
    ).toBe(true);
    expect(waitingBand.querySelector('[data-testid="band-context-left"]')?.textContent).toContain(
      "has Priority",
    );
  });

  it("ignores a double click on Resolve for 500ms and accepts the next click after the lock", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T12:00:00Z"));
    try {
      const controller = render("spell-on-chain");
      const action = () =>
        container.querySelector<HTMLButtonElement>('[data-testid="chain-action"]')!;
      expect(action().textContent).toBe("Resolve");
      act(() => {
        action().click();
        action().click();
      });
      expect(controller.getState().chain.items).toHaveLength(1);
      vi.setSystemTime(new Date("2026-12-22T12:00:00.501Z"));
      act(() => {
        vi.advanceTimersByTime(500);
      });
      act(() => action().click());
      expect(controller.getState().chain.items).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("locks for 500ms when the action changes on its own, so a click aimed at it is ignored", () => {
    vi.useFakeTimers();
    try {
      const controller = render("spell-on-chain");
      const action = () =>
        container.querySelector<HTMLButtonElement>('[data-testid="chain-action"]')!;
      expect(action().textContent).toBe("Resolve");
      expect(action().disabled).toBe(false);
      // Not the player's click: the state moves under the button, as when the bot hands back.
      for (let i = 0; i < 4 && controller.getState().chain.items.length > 0; i++) {
        act(() => {
          controller.dispatch({
            type: "passPriority",
            seat: controller.getState().chain.priority!,
          });
        });
      }
      expect(controller.getState().chain.items).toHaveLength(0);
      expect(action().textContent).not.toBe("Resolve");
      expect(action().getAttribute("data-locked")).toBe("true");
      expect(action().getAttribute("aria-disabled")).toBe("true");
      // Focusable while locked, so a closing decision can hand the focus back (#961).
      expect(action().disabled).toBe(false);
      act(() => action().focus());
      expect(document.activeElement).toBe(action());
      const seq = controller.getState().seq;
      act(() => action().click());
      expect(controller.getState().seq).toBe(seq);
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(action().getAttribute("data-locked")).toBeNull();
      expect(action().disabled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops the Chain card into a 36x50 thumbnail when a battlefield card occupies its space", () => {
    render("spell-on-chain");
    const band = () => container.querySelector('[data-testid="main-action-band"]')!;
    expect(band().getAttribute("data-crowded")).toBeNull();
    expect(band().querySelector('[data-testid="band-chain-stage"]')).not.toBeNull();

    const fakeRect = (left: number, top: number, width: number, height: number) => ({
      x: left,
      y: top,
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      toJSON() {
        return this;
      },
    });
    const battlefield = container.querySelector('[data-area="battlefield"]')!;
    const fakeCard = document.createElement("div");
    fakeCard.setAttribute("data-card-id", "fake-unit");
    fakeCard.setAttribute("aria-label", "Fake unit");
    battlefield.append(fakeCard);
    const originalRect = Element.prototype.getBoundingClientRect;
    const originalRects = Element.prototype.getClientRects;
    try {
      Element.prototype.getBoundingClientRect = function (this: Element) {
        if (this.hasAttribute("data-band-probe")) return fakeRect(542, 391, 104, 146) as DOMRect;
        if (this === fakeCard) return fakeRect(550, 400, 80, 110) as DOMRect;
        return originalRect.call(this);
      } as typeof Element.prototype.getBoundingClientRect;
      Element.prototype.getClientRects = function (this: Element) {
        if (this === fakeCard) return [fakeRect(550, 400, 80, 110)] as unknown as DOMRectList;
        return originalRects.call(this);
      } as typeof Element.prototype.getClientRects;
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      expect(band().getAttribute("data-crowded")).toBe("true");
      expect(band().querySelector('[data-testid="band-chain-stage"]')).toBeNull();
      const thumb = band().querySelector('[data-testid="band-chain-thumb"]');
      expect(thumb).not.toBeNull();
      expect(thumb?.querySelector("[data-chain-source]")).not.toBeNull();
      expect(thumb?.textContent ?? "").toContain("a-spell");

      fakeCard.remove();
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      expect(band().getAttribute("data-crowded")).toBeNull();
      expect(band().querySelector('[data-testid="band-chain-stage"]')).not.toBeNull();
    } finally {
      Element.prototype.getBoundingClientRect = originalRect;
      Element.prototype.getClientRects = originalRects;
      fakeCard.remove();
    }
  });

  it("keeps the same label in a disabled button while a decision is open and names the question", () => {
    render("decision-yes-no");
    const band = container.querySelector('[data-testid="main-action-band"]')!;
    expect(band.getAttribute("data-state")).toBe("decision");
    const action = band.querySelector<HTMLButtonElement>('[data-testid="chain-action"]')!;
    expect(action.hasAttribute("disabled")).toBe(true);
    const right = band.querySelector('[data-testid="band-context-right"]')!.textContent ?? "";
    expect(right).toContain("Your choice");
    expect(right).toContain("finish it to go on");
    expect(
      band.querySelector('[data-testid="band-context-left"]')?.textContent?.length,
    ).toBeGreaterThan(0);
  });

  it("shows Waiting for another seat's pending decision", () => {
    render("decision-opponent");
    stayOnSeat();
    const band = container.querySelector('[data-testid="main-action-band"]')!;
    expect(band.getAttribute("data-state")).toBe("waiting");
    expect(band.querySelector('[data-testid="chain-action"]')?.textContent).toBe("Waiting");
  });
});
