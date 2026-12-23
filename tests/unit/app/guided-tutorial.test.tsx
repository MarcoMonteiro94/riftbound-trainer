// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResumeHistory } from "@/lib/sim/client/match-controller";
import { PlayScreen } from "@/app/play/play-screen";
import { playStarterDecks } from "@/app/play/play-decks";
import { TutorialCoach } from "@/app/tutorial/tutorial-coach";
import { TUTORIAL_COMPLETE, TUTORIAL_STEPS, TUTORIAL_TOTAL } from "@/lib/sim/client";
import {
  clearTutorialProgress,
  markTutorialDone,
  parseTutorialProgress,
  readTutorialProgress,
  saveTutorialProgress,
  tutorialDone,
} from "@/lib/sim/client/tutorial-store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const sample: ResumeHistory = {
  intents: [{ type: "mulligan", seat: "p1", cardIds: [] }],
  applied: 1,
};

describe("tutorial progress store (#688)", () => {
  it("saves and reads the history back, and clears it", () => {
    saveTutorialProgress({ intents: [...sample.intents], applied: sample.applied });
    expect(readTutorialProgress()).toEqual(sample);
    clearTutorialProgress();
    expect(readTutorialProgress()).toBeNull();
  });

  it("ignores progress it cannot replay", () => {
    expect(parseTutorialProgress(null)).toBeNull();
    expect(parseTutorialProgress("{not json")).toBeNull();
    expect(
      parseTutorialProgress(JSON.stringify({ version: 2, intents: [], applied: 0 })),
    ).toBeNull();
    expect(
      parseTutorialProgress(JSON.stringify({ version: 1, intents: [], applied: 3 })),
    ).toBeNull();
    expect(
      parseTutorialProgress(JSON.stringify({ version: 1, intents: [1], applied: 1 })),
    ).toBeNull();
  });

  it("remembers that the tutorial was finished", () => {
    expect(tutorialDone()).toBe(false);
    markTutorialDone();
    expect(tutorialDone()).toBe(true);
  });
});

function cta() {
  return container.querySelector<HTMLAnchorElement>('[data-testid="guided-tutorial-cta"]');
}

describe("guided tutorial on /play (#688)", () => {
  it("starts, resumes and replays the tutorial", () => {
    act(() => root.render(<PlayScreen decks={playStarterDecks()} />));
    expect(cta()?.getAttribute("href")).toBe("/tutorial");
    expect(cta()?.textContent).toBe("Start tutorial");

    act(() => saveTutorialProgress({ intents: [...sample.intents], applied: 1 }));
    expect(cta()?.textContent).toBe("Resume tutorial");

    act(() => {
      clearTutorialProgress();
      markTutorialDone();
    });
    expect(cta()?.textContent).toBe("Tutorial");
    expect(cta()?.getAttribute("href")).toBe("/tutorial");
  });
});

describe("tutorial coach (#688)", () => {
  it("shows the current step with its number and a way out", () => {
    act(() => root.render(<TutorialCoach step={2} onReplay={() => {}} />));
    const card = container.querySelector('[data-testid="tutorial-step"]');
    expect(card?.textContent).toContain(`Step 3 of ${TUTORIAL_TOTAL}`);
    expect(card?.textContent).toContain(TUTORIAL_STEPS[2]!.title);
    expect(container.querySelector('[data-testid="tutorial-step-chip"]')?.textContent).toContain(
      TUTORIAL_STEPS[2]!.title,
    );
    expect(container.querySelector('[data-testid="tutorial-exit"]')?.getAttribute("href")).toBe(
      "/play",
    );
  });

  it("ends with a completion card that offers Play and a replay", () => {
    let replays = 0;
    act(() => root.render(<TutorialCoach step={TUTORIAL_COMPLETE} onReplay={() => replays++} />));
    const card = container.querySelector('[data-testid="tutorial-step"]');
    expect(card?.textContent).toContain("Tutorial complete");
    expect(
      container.querySelector('[data-testid="tutorial-done-play"]')?.getAttribute("href"),
    ).toBe("/play");
    const replay = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Replay tutorial",
    );
    act(() => replay!.click());
    expect(replays).toBe(1);
  });
});
