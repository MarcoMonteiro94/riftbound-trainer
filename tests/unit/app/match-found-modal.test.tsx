// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SEAT_COSMETICS } from "@/lib/cosmetics";
import type { RoomView } from "@/lib/sim/online";
import { MatchFoundModal } from "@/app/online/match-found-modal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

function freshRoot() {
  act(() => root.unmount());
  container.remove();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ROOM: RoomView = {
  code: "ROOM2345",
  hostSeat: "p1",
  status: "playing",
  seed: 7,
  seats: {
    p1: {
      seat: "p1",
      name: "Ana",
      connected: true,
      ready: true,
      deck: {
        name: "Annie – Dark Child",
        legend: "Annie - Dark Child",
        champion: "Annie - Fiery",
      },
    },
    p2: {
      seat: "p2",
      name: "Bia",
      connected: true,
      ready: true,
      deck: {
        name: "Garen – Might of Demacia",
        legend: "Garen - Might of Demacia",
        champion: "Garen - Commander",
      },
    },
  },
  matchId: "match-x",
  rematch: { status: "idle", votes: [] },
  spectatorCount: 0,
  canSpectate: false,
  practice: false,
  mode: "casual",
  cosmetics: {
    p1: { playmat: "playmat-fury", cardback: "cardback-chaos" },
    p2: { playmat: "playmat-calm", cardback: "cardback-calm" },
  },
};

const byTestId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.body.querySelector<T>(`[data-testid="${id}"]`);

function renderModal(options: {
  readonly room?: RoomView;
  readonly seat?: "p1" | "p2";
  readonly opponentConnected?: boolean;
  readonly seconds?: number;
  readonly onEnter?: () => void;
}) {
  freshRoot();
  const onEnter = options.onEnter ?? vi.fn();
  const render = (next?: { readonly opponentConnected?: boolean }) => {
    act(() =>
      root.render(
        <MatchFoundModal
          room={options.room ?? ROOM}
          seat={options.seat ?? "p1"}
          opponentConnected={next?.opponentConnected ?? options.opponentConnected ?? true}
          seconds={options.seconds ?? 4}
          onEnter={onEnter}
        />,
      ),
    );
  };
  render();
  return { onEnter, rerender: (next: { readonly opponentConnected?: boolean }) => render(next) };
}

describe("MatchFoundModal (#1164)", () => {
  it("shows both players, own deck, only the opponent legend, mode and cosmetics", () => {
    renderModal({});
    const dialog = byTestId("match-found-dialog")!;
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(byTestId("match-found-title")?.textContent).toBe("Match found");
    expect(byTestId("match-found-mode")?.textContent).toBe("Casual");
    expect(byTestId("match-found-player-you")?.textContent).toContain("Ana");
    expect(byTestId("match-found-player-you")?.textContent).toContain("Annie – Dark Child");
    expect(byTestId("match-found-player-you")?.textContent).toContain("Annie - Dark Child");
    expect(byTestId("match-found-player-opponent")?.textContent).toContain("Bia");
    expect(byTestId("match-found-player-opponent")?.textContent).toContain(
      "Garen - Might of Demacia",
    );
    expect(dialog.textContent).not.toContain("Garen – Might of Demacia");
    expect(dialog.textContent).not.toContain("Garen - Commander");
    expect(byTestId("match-found-avatar-you")?.getAttribute("aria-label")).toContain("Chaos Prism");
    expect(byTestId("match-found-avatar-opponent")?.getAttribute("aria-label")).toContain(
      "Calm Tide",
    );
    expect(byTestId("match-found-rating-you")).toBeNull();
    expect(byTestId("match-found-rating-opponent")).toBeNull();
    expect(byTestId("match-found-countdown")?.textContent).toContain("4");
    const live = document.body.querySelector('[aria-live="polite"][role="status"]');
    expect(live?.textContent).toMatch(/Match found/);
  });

  it("shows Ranked and both ratings only for a ranked room", () => {
    renderModal({
      room: { ...ROOM, mode: "ranked", ratings: { p1: 1240, p2: 1215 } },
    });
    expect(byTestId("match-found-mode")?.textContent).toBe("Ranked");
    expect(byTestId("match-found-rating-you")?.textContent).toContain("1240");
    expect(byTestId("match-found-rating-opponent")?.textContent).toContain("1215");
  });

  it("falls back to the default cosmetic when the room omits cosmetics", () => {
    renderModal({ room: { ...ROOM, cosmetics: undefined } });
    expect(byTestId("match-found-avatar-you")?.getAttribute("aria-label")).toContain(
      "Archive Gold",
    );
    expect(byTestId("match-found-avatar-opponent")?.getAttribute("aria-label")).toContain(
      "Archive Gold",
    );
  });

  it("focuses Enter match, traps Tab, and enters on click or Escape", () => {
    const first = renderModal({});
    expect(document.activeElement).toBe(byTestId("match-found-enter"));
    act(() => byTestId("match-found-enter")!.click());
    expect(first.onEnter).toHaveBeenCalledTimes(1);

    const second = renderModal({});
    act(() =>
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      ),
    );
    expect(second.onEnter).toHaveBeenCalledTimes(1);

    const third = renderModal({});
    act(() =>
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
      ),
    );
    expect(document.activeElement).toBe(byTestId("match-found-enter"));
    expect(third.onEnter).not.toHaveBeenCalled();
  });

  it("auto-enters after the short countdown", () => {
    vi.useFakeTimers();
    const { onEnter } = renderModal({ seconds: 4 });
    act(() => vi.advanceTimersByTime(3900));
    expect(onEnter).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(200));
    expect(onEnter).toHaveBeenCalledTimes(1);
  });

  it("waits at zero while the opponent is disconnected and enters when they reconnect", () => {
    vi.useFakeTimers();
    const { onEnter, rerender } = renderModal({
      seconds: 2,
      opponentConnected: false,
    });
    expect(byTestId("match-found-enter")?.hasAttribute("disabled")).toBe(true);
    expect(byTestId("match-found-opponent-status")?.textContent).toContain("Opponent disconnected");
    act(() => vi.advanceTimersByTime(2100));
    expect(onEnter).not.toHaveBeenCalled();
    expect(byTestId("match-found-dialog")).not.toBeNull();
    expect(byTestId("match-found-countdown")?.textContent).toContain("0s");
    expect(byTestId("match-found-enter")?.hasAttribute("disabled")).toBe(true);

    rerender({ opponentConnected: true });
    expect(onEnter).toHaveBeenCalledTimes(1);
  });

  it("keeps waiting at zero while the opponent stays disconnected", () => {
    vi.useFakeTimers();
    const { onEnter } = renderModal({ seconds: 2, opponentConnected: false });
    act(() => vi.advanceTimersByTime(10_000));
    expect(onEnter).not.toHaveBeenCalled();
    expect(byTestId("match-found-dialog")).not.toBeNull();
    expect(byTestId("match-found-countdown")?.textContent).toContain("0s");
    expect(byTestId("match-found-opponent-status")?.textContent).toContain("Opponent disconnected");
  });

  it("makes the table behind inert and restores it on unmount", () => {
    const table = document.createElement("div");
    table.setAttribute("data-testid", "match-table");
    document.body.appendChild(table);
    renderModal({});
    expect(table.hasAttribute("inert")).toBe(true);
    expect(table.getAttribute("aria-hidden")).toBe("true");
    act(() => root.unmount());
    expect(table.hasAttribute("inert")).toBe(false);
    expect(table.getAttribute("aria-hidden")).toBeNull();
  });
});

describe("match found modal CSS contract", () => {
  it("uses design tokens and disables motion under prefers-reduced-motion", async () => {
    const { readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const css = readFileSync(
      path.resolve(__dirname, "../../../src/app/online/match-found-modal.module.css"),
      "utf8",
    );
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(stripped).not.toMatch(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\(/i);
    expect(stripped).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(stripped).toMatch(/animation:\s*none/);
    expect(stripped).toMatch(/min-height:\s*calc\(var\(--touch-min\)\s*\+\s*var\(--space-1\)\)/);
    expect(DEFAULT_SEAT_COSMETICS).toBeDefined();
  });
});
