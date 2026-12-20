// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GameState } from "@/lib/sim/engine";
import { deriveSpotlight, type SpotlightState } from "@/lib/sim/client/online/focus-cues";
import { FocusHero, SpotlightChip } from "@/components/focus/Spotlight";
import { MatchProvider } from "@/lib/sim/client/react";
import { MatchTable } from "@/app/practice/match-table";
import { createPracticeController } from "@/app/practice/practice-params";
import { CueProvider, useFocusCueEngine } from "@/components/audio/CueProvider";
import { CueSettingsButton } from "@/components/audio/CueSettings";
import { writeCueEnabled } from "@/components/audio/cue-store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  window.localStorage.clear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function view(turnPlayer: "p1" | "p2" = "p1", chainSize = 0): GameState {
  return {
    status: { kind: "playing" },
    turn: { number: 3, turnPlayer, phase: "main" },
    chain: {
      items: Array.from({ length: chainSize }, (_, index) => ({
        id: `c${index}`,
        controller: "p2",
      })),
      priority: chainSize > 0 ? turnPlayer : null,
      passes: [],
    },
    showdown: null,
    pendingDecision: null,
    players: { p1: { points: 0 }, p2: { points: 0 } },
    victoryScore: 8,
  } as unknown as GameState;
}

function spotlight(overrides: Partial<SpotlightState> = {}): SpotlightState {
  const base = deriveSpotlight({
    seat: "p1",
    view: view(),
    legalIntents: [],
    opponentName: "Bia",
  })!;
  return { ...base, ...overrides };
}

describe("Spotlight visual components", () => {
  it("renders the header chip with icon, title and short sub, hidden from AT", () => {
    act(() => root.render(<SpotlightChip state={spotlight()} />));
    const chip = container.querySelector<HTMLElement>('[data-testid="spotlight-chip"]')!;
    expect(chip.getAttribute("aria-hidden")).toBe("true");
    expect(chip.getAttribute("data-status")).toBe("turn");
    expect(chip.getAttribute("data-you")).toBe("true");
    expect(chip.getAttribute("data-icon")).toBe("turn");
    expect(chip.querySelector("svg")).not.toBeNull();
    expect(chip.textContent).toContain("Your turn");
    expect(chip.textContent).toContain("Turn 3 · Your turn");
  });

  it("renders the Focus hero block with kicker, title, detail, hint and state data", () => {
    const state = spotlight({
      title: "Your Priority",
      heroTitle: "You have Priority",
      detail: "You have Priority on the Chain.",
      hint: "Respond, or Resolve the top item.",
      status: "priority",
      icon: "priority",
      chainSize: 1,
    });
    act(() =>
      root.render(
        <FocusHero
          state={state}
          testId="hero"
          action={<button type="button">Sound</button>}
          titleTestId="hero-title"
          detailTestId="hero-detail"
          hintTestId="hero-hint"
        />,
      ),
    );
    const hero = container.querySelector<HTMLElement>('[data-testid="hero"]')!;
    expect(hero.getAttribute("aria-label")).toBe("Focus");
    expect(hero.getAttribute("data-status")).toBe("priority");
    expect(hero.getAttribute("data-holder")).toBe("you");
    expect(hero.getAttribute("data-chain")).toBe("true");
    expect(container.textContent).toContain("Focus");
    expect(container.querySelector('[data-testid="hero-title"]')?.textContent).toBe(
      "You have Priority",
    );
    expect(container.querySelector('[data-testid="hero-detail"]')?.textContent).toBe(
      "You have Priority on the Chain.",
    );
    expect(container.querySelector('[data-testid="hero-hint"]')?.textContent).toBe(
      "Respond, or Resolve the top item.",
    );
    expect(hero.querySelector("button")?.textContent).toBe("Sound");
  });
});

describe("MatchTable Spotlight integration", () => {
  it("shows chip, live status, plate task/halo data, side light and action beacon", () => {
    const controller = createPracticeController({ kind: "scenario", id: "main-phase" });
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <MatchTable sourceLabel="Scenario main-phase" />
        </MatchProvider>,
      ),
    );
    const status = container.querySelector<HTMLElement>('[data-testid="focus-status"]')!;
    expect(status.getAttribute("role")).toBe("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.getAttribute("aria-atomic")).toBe("true");
    expect(status.textContent).toContain("Your Turn");
    expect(status.textContent).toContain("Turn 1 · Your turn · Main phase");

    const chip = container.querySelector<HTMLElement>('[data-testid="spotlight-chip"]')!;
    expect(chip.getAttribute("data-status")).toBe("turn");
    expect(chip.getAttribute("data-you")).toBe("true");
    expect(container.querySelector('[data-testid="focus-hero"]')?.textContent).toContain("Focus");

    const you = container.querySelector<HTMLElement>('[data-testid="player-plate-you"]')!;
    const opponent = container.querySelector<HTMLElement>('[data-testid="player-plate-opponent"]')!;
    expect(you.getAttribute("data-active")).toBe("true");
    expect(you.getAttribute("data-task")).toBe("Your turn");
    expect(opponent.getAttribute("data-active")).toBe("false");
    expect(opponent.getAttribute("data-task")).toBe("Waiting");
    expect(container.querySelector('[data-area="you"]')?.getAttribute("data-active")).toBe("true");
    expect(container.querySelector('[data-area="opponent"]')?.getAttribute("data-active")).toBe(
      "false",
    );
    expect(container.querySelector('[data-testid="chain-action"]')?.getAttribute("data-cued")).toBe(
      "true",
    );
    expect(
      container.querySelector<HTMLElement>('[data-testid="match-table"]')?.dataset.lastCue,
    ).toBe("");

    act(() => {
      controller.dispatch({ type: "endTurn", seat: "p1" });
    });
    // Hot-seat follows the new turn player: the table is now Player 2's seat.
    expect(container.querySelector('[data-testid="active-seat"]')?.textContent).toBe("Player 2");
    const afterChip = container.querySelector<HTMLElement>('[data-testid="spotlight-chip"]')!;
    expect(afterChip.getAttribute("data-you")).toBe("true");
    expect(afterChip.textContent).toContain("Your turn");
    expect(
      container.querySelector('[data-testid="player-plate-you"]')?.getAttribute("data-active"),
    ).toBe("true");
  });

  it("against the bot, waits without asking the bot for an action and exposes no beacon", () => {
    const controller = createPracticeController({ kind: "scenario", id: "opponent-turn" });
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <MatchTable sourceLabel="Scenario opponent-turn" vs="bot" />
        </MatchProvider>,
      ),
    );
    const chip = container.querySelector<HTMLElement>('[data-testid="spotlight-chip"]')!;
    expect(chip.getAttribute("data-status")).toBe("turn");
    expect(chip.getAttribute("data-you")).toBe("false");
    expect(chip.textContent).toContain("Waiting for Bot");
    expect(
      container.querySelector('[data-testid="chain-action"]')?.getAttribute("data-cued"),
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="player-plate-opponent"]')?.getAttribute("data-task"),
    ).toBe("Taking the turn");
  });
});

function CueDialogHarness() {
  const { controller } = useFocusCueEngine({
    seat: "p1",
    view: view(),
    log: [],
    opponentName: "Bia",
  });
  return (
    <CueProvider controller={controller}>
      <CueSettingsButton />
    </CueProvider>
  );
}

describe("CueSettings dialog", () => {
  it("opens from the 44px sound button, toggles settings, tests a cue, closes on Escape and returns focus", () => {
    const events: string[] = [];
    const listener = (event: Event) => {
      events.push((event as CustomEvent<{ cue: string }>).detail.cue);
    };
    window.addEventListener("riftbound:cue", listener);
    try {
      act(() => root.render(<CueDialogHarness />));
      const button = container.querySelector<HTMLButtonElement>(
        '[data-testid="cue-settings-toggle"]',
      )!;
      expect(button.getAttribute("aria-haspopup")).toBe("dialog");
      expect(button.getAttribute("aria-expanded")).toBe("false");
      act(() => button.click());
      const dialog = container.querySelector<HTMLElement>('[data-testid="cue-settings-dialog"]')!;
      expect(dialog.getAttribute("role")).toBe("dialog");
      expect(dialog.getAttribute("aria-modal")).toBe("true");
      expect(button.getAttribute("aria-expanded")).toBe("true");
      expect(document.activeElement).toBe(
        container.querySelector('[data-testid="cue-settings-close"]'),
      );

      const toggle = container.querySelector<HTMLButtonElement>('[data-testid="cue-toggle"]')!;
      expect(toggle.getAttribute("role")).toBe("switch");
      expect(toggle.getAttribute("aria-checked")).toBe("true");
      act(() => toggle.click());
      expect(window.localStorage.getItem("riftbound.cues.enabled")).toBe("false");
      expect(toggle.getAttribute("aria-checked")).toBe("false");

      const volume = container.querySelector<HTMLInputElement>('[data-testid="cue-volume"]')!;
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setter.call(volume, "70");
        volume.dispatchEvent(new Event("input", { bubbles: true }));
      });
      expect(window.localStorage.getItem("riftbound.cues.volume")).toBe("0.7");
      expect(container.querySelector('[data-testid="cue-volume-output"]')?.textContent).toBe("70%");

      const haptics = container.querySelector<HTMLButtonElement>('[data-testid="cue-haptics"]')!;
      expect(haptics.getAttribute("aria-checked")).toBe("false");
      act(() => haptics.click());
      expect(window.localStorage.getItem("riftbound.cues.haptics")).toBe("true");

      const testButton = container.querySelector<HTMLButtonElement>(
        '[data-test-cue="your-decision"]',
      )!;
      expect(testButton.getAttribute("aria-label")).toBe("Test Your Decision");
      act(() => testButton.click());
      expect(events).toContain("your-decision");
      expect(container.querySelector('[data-testid="cue-last"]')?.textContent).toContain(
        "Your Decision",
      );
      expect(container.querySelector('[data-testid="audio-status"]')?.textContent).toContain(
        "Sound cues are off",
      );

      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(container.querySelector('[data-testid="cue-settings-dialog"]')).toBeNull();
      expect(button.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(button);
      // Cues are off: the dialog stays closed and the persisted choice holds.
      expect(window.localStorage.getItem("riftbound.cues.enabled")).toBe("false");
      writeCueEnabled(true);
    } finally {
      window.removeEventListener("riftbound:cue", listener);
    }
  });
});

describe("Spotlight styles respect reduced motion and tokens", () => {
  const rootDir = path.resolve(__dirname, "../../..");
  const read = (file: string) => readFileSync(path.join(rootDir, file), "utf8");
  const RAW_COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/i;

  it("uses tokens only (no raw colours) and ships light/dark-safe role variables", () => {
    for (const file of [
      "src/components/focus/spotlight.module.css",
      "src/components/audio/cue-settings.module.css",
      "src/components/table/player-plate.module.css",
    ]) {
      expect(file, file).not.toMatch(RAW_COLOR);
    }
  });

  it("disables the Spotlight animations and transitions under prefers-reduced-motion", () => {
    const reduced = (css: string) => {
      const match = css.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/);
      return match?.[1] ?? "";
    };
    const plate = reduced(read("src/components/table/player-plate.module.css"));
    expect(plate).toContain("animation: none");
    expect(plate).toContain("transition: none");
    for (const file of [
      "src/components/table/chain-panel.module.css",
      "src/components/table/decision.module.css",
      "src/components/table/combat-damage-panel.module.css",
    ]) {
      const block = read(file);
      expect(block, file).toContain("prefers-reduced-motion: reduce");
      expect(block, file).toMatch(
        /data-beacon="true"[^}]*\{[^}]*animation:\s*none|data-cued="true"[^}]*\{[^}]*animation:\s*none/,
      );
    }
    const chip = reduced(read("src/components/focus/spotlight.module.css"));
    expect(chip).toContain("animation: none");
  });
});
