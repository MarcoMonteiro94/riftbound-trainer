// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchTable } from "@/app/practice/match-table";
import { MainButtonPositionControl } from "@/components/table/MainButtonPositionControl";
import { ChainAction } from "@/components/table/ChainPanel";
import {
  MAIN_BUTTON_STORAGE_KEY,
  writeMainButtonPosition,
  type MainButtonPosition,
} from "@/components/table/main-button-position";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import type { MatchClocks, RoomView } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import { OnlineResponseProvider } from "@/app/online/slots/response-modal";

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

function mountController(controller: MatchController, key = "match") {
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <MatchTable key={key} sourceLabel="Scenario" />
      </MatchProvider>,
    ),
  );
  return controller;
}

function action(): HTMLButtonElement {
  const actions = container.querySelectorAll<HTMLButtonElement>('[data-testid="chain-action"]');
  expect(actions).toHaveLength(1);
  return actions[0]!;
}

describe("main button positions preference (#1295)", () => {
  it("defaults to Center on desktop and Classic on phones, honoring a stored choice on both", () => {
    const control = () => container.querySelector('[data-testid="main-button-settings"]')!;
    act(() => root.render(<MainButtonPositionControl />));
    setLayout(false);
    act(() => root.render(<MainButtonPositionControl key="phone" />));
    expect(control().textContent).toContain("Classic");
    expect(control().querySelectorAll('input[type="radio"]')).toHaveLength(5);
    const phoneRadios = [...control().querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(phoneRadios.map((radio) => radio.value)).toEqual([
      "center",
      "side",
      "hand",
      "table",
      "classic",
    ]);
    expect(phoneRadios.find((radio) => radio.value === "classic")!.checked).toBe(true);
    expect(control().textContent).toContain("Default");
    expect(control().textContent).toContain("Tap the table");
    expect(control().querySelector('[data-testid="main-button-help"]')?.textContent).toBe(
      "Resolve and Pass Focus on the right, End Turn on the left.",
    );
    act(() => writeMainButtonPosition("side"));
    expect(window.localStorage.getItem(MAIN_BUTTON_STORAGE_KEY)).toBe("side");
    expect(control().querySelector('[data-testid="main-button-help"]')?.textContent).toBe(
      "Below your score, on the left.",
    );
  });

  it("shows five diagrams and the per-device help and Default on desktop", () => {
    act(() => root.render(<MainButtonPositionControl />));
    const settings = container.querySelector('[data-testid="main-button-settings"]')!;
    expect(settings.querySelectorAll("svg")).toHaveLength(5);
    const radios = [...settings.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.find((radio) => radio.value === "center")!.checked).toBe(true);
    expect(settings.textContent).toContain("Default");
    expect(settings.textContent).toContain("Click the table");
    expect(settings.querySelector('[data-testid="main-button-help"]')?.textContent).toBe(
      "Between the battlefields and your zone.",
    );
    const hands = [...settings.querySelectorAll("label")].find((label) =>
      label.textContent?.includes("Beside the hand"),
    )!;
    act(() => hands.querySelector<HTMLInputElement>("input")!.click());
    expect(settings.querySelector('[data-testid="main-button-help"]')?.textContent).toBe(
      "To the right of your hand.",
    );
    const table = [...settings.querySelectorAll("label")].find((label) =>
      label.textContent?.includes("Click the table"),
    )!;
    act(() => table.querySelector<HTMLInputElement>("input")!.click());
    expect(settings.querySelector('[data-testid="main-button-help"]')?.textContent).toBe(
      "Click any empty spot on the battlefields. End Turn stays a button.",
    );
  });
});

const POSITIONS: readonly MainButtonPosition[] = ["center", "side", "hand", "table", "classic"];

describe("one chain-action in every position and device (#1295)", () => {
  for (const desktop of [true, false]) {
    for (const pos of POSITIONS) {
      it(`${desktop ? "desktop" : "phone"} ${pos}: one action with the action name and its place`, () => {
        setLayout(desktop);
        window.localStorage.setItem(MAIN_BUTTON_STORAGE_KEY, pos);
        mountController(createScenarioController("spell-on-chain"));
        const button = action();
        expect(button.getAttribute("data-kind")).toBe("passPriority");
        expect(button.getAttribute("data-place")).toBe(
          pos === "classic"
            ? "chain"
            : pos === "center"
              ? desktop
                ? "band"
                : "center-mobile"
              : pos,
        );
        const name = button.getAttribute("aria-label") ?? button.textContent?.trim();
        expect(name).toBe("Resolve");
        const hint =
          pos === "table"
            ? container.querySelector('[data-testid="table-action-pill"] [data-shortcut-key]')
            : button.querySelector("[data-shortcut-key]");
        expect(hint, `${pos}: shortcut hint`).not.toBeNull();
      });
    }
  }

  for (const desktop of [true, false]) {
    it(`${desktop ? "desktop" : "phone"} keeps one action for Showdown and End Turn in all five positions`, () => {
      setLayout(desktop);
      for (const pos of POSITIONS) {
        window.localStorage.setItem(MAIN_BUTTON_STORAGE_KEY, pos);
        mountController(createScenarioController("showdown"), `show-${pos}`);
        expect(action().getAttribute("aria-label") ?? action().textContent).toContain("Pass Focus");
        mountController(createScenarioController("main-phase"), `turn-${pos}`);
        expect(action().textContent).toBe("End Turn");
      }
    });
  }

  it("table position keeps End Turn as a real button at the Classic column", () => {
    window.localStorage.setItem(MAIN_BUTTON_STORAGE_KEY, "table");
    const controller = mountController(createScenarioController("main-phase"));
    const button = action();
    expect(button.textContent).toBe("End Turn");
    expect(button.getAttribute("data-place")).toBe("table");
    act(() => button.click());
    expect(controller.getState().turn.turnPlayer).toBe("p2");
  });
});

describe("The 500ms lock is shared by all five positions (#1295)", () => {
  for (const pos of POSITIONS) {
    it(`${pos}: ignores a double click and a double Space, then accepts after 500ms`, () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-22T12:00:00Z"));
      try {
        window.localStorage.setItem(MAIN_BUTTON_STORAGE_KEY, pos);
        const controller = mountController(createScenarioController("spell-on-chain"));
        const seqBefore = controller.getState().seq;
        act(() => action().click());
        const seqAfterFirst = controller.getState().seq;
        expect(seqAfterFirst).toBeGreaterThan(seqBefore);
        act(() => action().click());
        expect(controller.getState().seq).toBe(seqAfterFirst);
        act(() => {
          vi.setSystemTime(new Date("2026-12-22T12:00:00.501Z"));
          vi.advanceTimersByTime(501);
        });
        act(() => action().click());
        expect(controller.getState().seq).toBeGreaterThan(seqAfterFirst);

        // Keyboard (Space = the main action) goes through the same lock.
        const keyController = mountController(
          createScenarioController("spell-on-chain"),
          `key-${pos}`,
        );
        const seq0 = keyController.getState().seq;
        act(() => {
          window.dispatchEvent(
            new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }),
          );
        });
        const seq1 = keyController.getState().seq;
        expect(seq1).toBeGreaterThan(seq0);
        act(() => {
          window.dispatchEvent(
            new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }),
          );
        });
        expect(keyController.getState().seq).toBe(seq1);
        act(() => {
          vi.setSystemTime(new Date("2026-12-22T12:00:02Z"));
          vi.advanceTimersByTime(600);
        });
        act(() => {
          window.dispatchEvent(
            new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }),
          );
        });
        expect(keyController.getState().seq).toBeGreaterThan(seq1);
      } finally {
        vi.useRealTimers();
      }
    });
  }
});

describe("Click the table only resolves from an empty battlefield spot (#1295)", () => {
  it("ignores clicks while Setup is open with a blocker, then resolves", () => {
    window.localStorage.setItem(MAIN_BUTTON_STORAGE_KEY, "table");
    const controller = mountController(createScenarioController("spell-on-chain"));
    const setup = container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!;
    act(() => setup.click());
    const seq = controller.getState().seq;
    act(() => action().click());
    expect(controller.getState().seq).toBe(seq);
    act(() => container.querySelector<HTMLButtonElement>("#practice-setup button")!.click());
    act(() => action().click());
    expect(controller.getState().seq).toBeGreaterThan(seq);
  });
});

const EMPTY_CLOCKS: MatchClocks = { actionDeadlineAt: {}, disconnectDeadlineAt: {} };
const ROOM: RoomView = {
  code: "ROOM2345",
  hostSeat: "p1",
  status: "playing",
  seed: 31,
  seats: {
    p1: { seat: "p1", name: "Ana", connected: true, ready: true },
    p2: { seat: "p2", name: "Bia", connected: true, ready: true },
  },
  matchId: "match-x",
  rematch: { status: "idle", votes: [] },
  spectatorCount: 0,
  canSpectate: false,
  practice: false,
  mode: "casual",
};

/** p1's Discipline + Hall trigger on the Chain; p2 holds Priority with Defy legal. */
function responseController(): MatchController {
  const base = createScenarioController("hall-discipline-defy");
  const decision = base.getState().pendingDecision!;
  base.dispatch({
    type: "decide",
    seat: decision.seat,
    decisionId: decision.id,
    answer: true,
  });
  base.dispatch({ type: "passPriority", seat: "p1" });
  return base;
}

describe("the online response window stays on top in every position (#1295)", () => {
  for (const desktop of [true, false]) {
    for (const pos of POSITIONS) {
      it(`${desktop ? "desktop" : "phone"} ${pos}: Respond… reopens the dialog`, () => {
        setLayout(desktop);
        window.localStorage.setItem(MAIN_BUTTON_STORAGE_KEY, pos);
        const controller = responseController();
        const place =
          pos === "center"
            ? desktop
              ? "band"
              : "center-mobile"
            : pos === "side" || pos === "table"
              ? "column"
              : pos === "hand"
                ? "hand"
                : "chain";
        act(() =>
          root.render(
            <MatchProvider controller={controller}>
              <OnlineResponseProvider
                seat="p2"
                opponentName="Bia"
                connection={"connected" as ConnectionStatus}
                clocks={EMPTY_CLOCKS}
                pendingIntent={false}
              >
                <div data-testid="match-table">
                  <ChainAction seat="p2" place={place as never} />
                </div>
              </OnlineResponseProvider>
            </MatchProvider>,
          ),
        );
        const button = action();
        expect(button.textContent).toContain("Respond…");
        expect(button.getAttribute("data-respond")).toBe("true");
        expect(button.disabled).toBe(false);
        // Minimize the dialog, then reopen it through the one chain-action.
        act(() => {
          document.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
          );
        });
        expect(document.body.querySelector('[data-testid="response-dialog"]')).toBeNull();
        act(() => button.click());
        expect(document.body.querySelector('[data-testid="response-dialog"]')).not.toBeNull();
        expect(ROOM.code).toBe("ROOM2345");
      });
    }
  }
});
