// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutoResolveControl } from "@/app/practice/auto-resolve-control";
import { MatchTable } from "@/app/practice/match-table";
import {
  AUTO_RESOLVE_STORAGE_KEY,
  storeAutoResolve,
  storedAutoResolve,
} from "@/app/practice/practice-params";
import { watchInterruptions } from "@/app/practice/watch-interruptions";
import {
  MAIN_BUTTON_STORAGE_KEY,
  type MainButtonPosition,
} from "@/components/table/main-button-position";
import { MatchProvider } from "@/lib/sim/client/react";
import type { CardInstanceId } from "@/lib/sim/engine";
import {
  createAutoResolvePacer,
  createScenarioController,
  type MatchController,
} from "@/lib/sim/client";

/** #1296: Off, On and Hold on the screen. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const originalMatchMedia = window.matchMedia;
const originalClientWidth = Object.getOwnPropertyDescriptor(
  document.documentElement,
  "clientWidth",
);
const originalInnerWidth = Object.getOwnPropertyDescriptor(window, "innerWidth");
const originalInnerHeight = Object.getOwnPropertyDescriptor(window, "innerHeight");

function matches(query: string, desktop: boolean): boolean {
  const width = desktop ? 1440 : 390;
  const height = desktop ? 900 : 844;
  if (query.includes("hover: hover") || query.includes("pointer: fine")) return desktop;
  return query.split(/\s+and\s+/).every((part) => {
    const minW = /\(min-width:\s*([\d.]+)px\)/.exec(part);
    if (minW) return width >= Number(minW[1]);
    const maxW = /\(max-width:\s*([\d.]+)px\)/.exec(part);
    if (maxW) return width <= Number(maxW[1]);
    const minH = /\(min-height:\s*([\d.]+)px\)/.exec(part);
    if (minH) return height >= Number(minH[1]);
    const maxH = /\(max-height:\s*([\d.]+)px\)/.exec(part);
    if (maxH) return height <= Number(maxH[1]);
    return false;
  });
}

function setLayout(desktop: boolean) {
  Object.defineProperty(document.documentElement, "clientWidth", {
    configurable: true,
    value: desktop ? 1440 : 390,
  });
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: desktop ? 1440 : 390,
  });
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    value: desktop ? 900 : 844,
  });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: matches(query, desktop),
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
  setLayout(true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: originalMatchMedia,
  });
  if (originalClientWidth === undefined)
    delete (document.documentElement as unknown as { clientWidth?: number }).clientWidth;
  else Object.defineProperty(document.documentElement, "clientWidth", originalClientWidth);
  if (originalInnerWidth === undefined)
    delete (window as unknown as { innerWidth?: number }).innerWidth;
  else Object.defineProperty(window, "innerWidth", originalInnerWidth);
  if (originalInnerHeight === undefined)
    delete (window as unknown as { innerHeight?: number }).innerHeight;
  else Object.defineProperty(window, "innerHeight", originalInnerHeight);
  vi.restoreAllMocks();
});

function mount(position: MainButtonPosition): MatchController {
  window.localStorage.setItem(MAIN_BUTTON_STORAGE_KEY, position);
  // The match applies the saved choice, as after picking Hold in Setup.
  storeAutoResolve("hold");
  const controller = createScenarioController("main-phase");
  controller.setAutoResolvePacer(createAutoResolvePacer());
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <MatchTable sourceLabel="Scenario" vs="bot" />
      </MatchProvider>,
    ),
  );
  return controller;
}

function playSpell(controller: MatchController): void {
  const intent = controller
    .legalIntents("p1")
    .find(
      (i) =>
        i.type === "playCard" &&
        controller.defs[controller.getState().cards[i.cardId as CardInstanceId]!.defId]?.type ===
          "spell",
    );
  act(() => void controller.dispatch(intent!));
}

function action(): HTMLButtonElement {
  const all = container.querySelectorAll<HTMLButtonElement>('[data-testid="chain-action"]');
  expect(all).toHaveLength(1);
  return all[0]!;
}

const name = () => action().getAttribute("aria-label") ?? action().textContent;
const chain = (c: MatchController) => c.getState().chain.items.length;
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const press = (key: string, target: EventTarget = window) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });

describe("Auto resolve preference (#1296)", () => {
  it("migrates the old checkbox value: checked is On, unchecked is Off", () => {
    expect(storedAutoResolve()).toBe("on");
    window.localStorage.setItem(AUTO_RESOLVE_STORAGE_KEY, "true");
    expect(storedAutoResolve()).toBe("on");
    window.localStorage.setItem(AUTO_RESOLVE_STORAGE_KEY, "false");
    expect(storedAutoResolve()).toBe("off");
    storeAutoResolve("hold");
    expect(storedAutoResolve()).toBe("hold");
    expect(window.localStorage.getItem(AUTO_RESOLVE_STORAGE_KEY)).toBe("hold");
  });

  it("offers Off, On and Hold with the help of the choice", () => {
    window.localStorage.setItem(AUTO_RESOLVE_STORAGE_KEY, "false");
    act(() => root.render(<AutoResolveControl />));
    const radios = [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((radio) => radio.parentElement?.textContent)).toEqual(["Off", "On", "Hold"]);
    expect(radios[0]!.checked).toBe(true);
    expect(container.textContent).toContain("You resolve everything yourself.");
    act(() => radios[2]!.click());
    expect(storedAutoResolve()).toBe("hold");
    expect(container.textContent).toContain(
      "Your own Chain resolves after 2 seconds. Press Hold to stop it.",
    );
    act(() => radios[1]!.click());
    expect(container.textContent).toContain("Your own Chain resolves by itself.");
  });
});

const POSITIONS: readonly MainButtonPosition[] = ["center", "side", "hand", "table", "classic"];

describe("Hold on the main button (#1296)", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  for (const desktop of [true, false]) {
    for (const position of POSITIONS) {
      it(`${desktop ? "desktop" : "phone"} ${position}: Hold takes the click at once and stops the Chain`, () => {
        setLayout(desktop);
        const controller = mount(position);
        playSpell(controller);
        expect(name()).toBe("Hold");
        expect(action().getAttribute("data-kind")).toBe("hold");
        // The shared 500ms lock does not swallow Hold.
        expect(action().getAttribute("data-locked")).toBeNull();
        expect(action().getAttribute("aria-disabled")).toBeNull();
        expect(container.querySelector('[data-testid="auto-pass-timer"]')).not.toBeNull();
        act(() => action().click());
        expect(name()).toBe("Resolve");
        expect(container.querySelector('[data-testid="auto-pass-timer"]')).toBeNull();
        wait(10_000);
        expect(chain(controller)).toBe(1);
        // The second click of a double click lands on the locked Resolve.
        expect(chain(controller)).toBe(1);
        act(() => action().click());
        expect(chain(controller)).toBe(1);
        wait(501);
        act(() => action().click());
        expect(controller.getState().chain.passes).toContain("p1");
      });
    }
  }

  it("a click that arrives just after the time is up does not End Turn", () => {
    const controller = mount("side");
    playSpell(controller);
    act(() => void controller.dispatch({ type: "passPriority", seat: "p2" }));
    wait(2_000);
    wait(0);
    if (chain(controller) > 0) {
      act(() => void controller.dispatch({ type: "passPriority", seat: "p2" }));
    }
    expect(chain(controller)).toBe(0);
    expect(name()).toBe("End Turn");
    act(() => action().click());
    expect(controller.getState().turn.turnPlayer).toBe("p1");
  });

  it("H holds; Space does not; H in a text field does nothing", () => {
    const controller = mount("center");
    playSpell(controller);
    const field = document.createElement("input");
    document.body.append(field);
    press("h", field);
    press(" ");
    expect(name()).toBe("Hold");
    press("h");
    expect(name()).toBe("Resolve");
    wait(5_000);
    expect(chain(controller)).toBe(1);
  });

  it("On shows Resolving, which takes no click", () => {
    const controller = mount("side");
    act(() => storeAutoResolve("on"));
    playSpell(controller);
    expect(name()).toBe("Resolving");
    expect(action().getAttribute("aria-disabled")).toBe("true");
    const seq = controller.getState().seq;
    act(() => action().click());
    press("h");
    expect(controller.getState().seq).toBe(seq);
    wait(350);
    expect(controller.getState().seq).toBeGreaterThan(seq);
  });

  it("Click the table says what is resolving and that a tap holds it", () => {
    const controller = mount("table");
    playSpell(controller);
    expect(container.textContent).toMatch(/Resolving \S+.* · click to hold/);
    act(() => action().click());
    expect(container.textContent).toMatch(/Click the table to resolve/);
  });

  it("removing the pacer leaves no timer behind", () => {
    const controller = mount("side");
    playSpell(controller);
    wait(600);
    const before = vi.getTimerCount();
    act(() => controller.setAutoResolvePacer(null));
    expect(vi.getTimerCount()).toBeLessThan(before);
  });
});

describe("The countdown stops behind a modal or a hidden tab (#1296)", () => {
  it("reports dialogs and tab visibility, then stops watching", async () => {
    const changes: boolean[] = [];
    const stop = watchInterruptions((value) => changes.push(value));
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.append(dialog);
    await Promise.resolve();
    dialog.remove();
    await Promise.resolve();
    const state = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    state.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    stop();
    document.body.append(dialog);
    await Promise.resolve();
    expect(changes).toEqual([false, true, false, true, false]);
  });

  it("reports an open play bar apart from the modals, and ignores the error toast", async () => {
    const changes: [boolean, boolean][] = [];
    const stop = watchInterruptions((modal, responding) => changes.push([modal, responding]));
    const bar = document.createElement("div");
    bar.setAttribute("data-testid", "play-action");
    document.body.append(bar);
    await Promise.resolve();
    bar.remove();
    await Promise.resolve();
    bar.setAttribute("data-top-toast", "");
    document.body.append(bar);
    await Promise.resolve();
    bar.remove();
    stop();
    expect(changes).toEqual([
      [false, false],
      [false, true],
      [false, false],
    ]);
  });
});
