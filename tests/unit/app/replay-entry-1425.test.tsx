// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchDetailPanel } from "@/app/you/you-detail";
import type { UserMatchDetail } from "@/app/you/you-data";
import { MatchLifecycle, type TrainingReplayLink } from "@/app/practice/match-lifecycle";
import { persistMatch } from "@/app/practice/practice-persistence";
import { createPracticeController, type PracticeSetup } from "@/app/practice/practice-params";
import { MatchProvider } from "@/lib/sim/client/react";
import {
  clearMatchResults,
  readMatchResults,
  recordMatchResult,
  type MatchController,
  type MatchResult,
} from "@/lib/sim/client";
import type { IntentInput } from "@/lib/sim/engine";
import {
  clearTrainingReplays,
  listTrainingReplays,
  readTrainingReplay,
  saveTrainingReplay,
} from "@/lib/offline/replays";
import type { MatchReplay } from "@/lib/sim/replay";
import { MatchHistory } from "@/app/play/match-history";
import { DETAIL_FIXTURE } from "./you-fixtures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  clearMatchResults();
  await clearTrainingReplays();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

const detailOf = (hasReplay: boolean): UserMatchDetail => ({
  ...DETAIL_FIXTURE,
  hasReplay,
  details: DETAIL_FIXTURE.details === null ? null : { ...DETAIL_FIXTURE.details, openingHand: [] },
});

describe("Watch replay in the profile (#1425)", () => {
  it("shows the link in the opened match only when hasReplay is true", () => {
    act(() =>
      root.render(
        <MatchDetailPanel state={{ status: "ok", data: detailOf(true) }} onRetry={() => {}} />,
      ),
    );
    const link = container.querySelector<HTMLAnchorElement>('[data-testid="you-watch-replay"]')!;
    expect(link.textContent).toBe("Watch replay");
    expect(link.getAttribute("href")).toBe(`/you/matches/${DETAIL_FIXTURE.matchId}/replay`);

    act(() =>
      root.render(
        <MatchDetailPanel state={{ status: "ok", data: detailOf(false) }} onRetry={() => {}} />,
      ),
    );
    expect(container.querySelector('[data-testid="you-watch-replay"]')).toBeNull();
  });
});

describe("Watch replay on the bot result (#1425)", () => {
  function renderResult(trainingReplay: TrainingReplayLink | null | undefined, bot = true) {
    const controller = createPracticeController({ kind: "seed", seed: 1, setup: "auto" });
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <MatchLifecycle
            seat="p1"
            botSeat={bot ? "p2" : undefined}
            onRematch={() => {}}
            onNewGame={() => {}}
            trainingReplay={trainingReplay}
          />
        </MatchProvider>,
      ),
    );
    act(() => void controller.dispatch({ type: "concede", seat: "p1" }));
  }

  it("reserves the slot while saving and reveals the link once ready", () => {
    renderResult(null);
    expect(container.querySelector('[data-testid="game-result"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="training-replay-placeholder"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="training-watch-replay"]')).toBeNull();

    act(() =>
      root.render(
        <MatchProvider controller={createCurrentController()}>
          <MatchLifecycle
            seat="p1"
            botSeat="p2"
            onRematch={() => {}}
            onNewGame={() => {}}
            trainingReplay={{ href: "/play/replay/1-1", ready: false }}
          />
        </MatchProvider>,
      ),
    );
    expect(container.querySelector('[data-testid="training-replay-placeholder"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="training-watch-replay"]')).toBeNull();

    act(() =>
      root.render(
        <MatchProvider controller={createCurrentController()}>
          <MatchLifecycle
            seat="p1"
            botSeat="p2"
            onRematch={() => {}}
            onNewGame={() => {}}
            trainingReplay={{ href: "/play/replay/1-1", ready: true }}
          />
        </MatchProvider>,
      ),
    );
    const link = container.querySelector<HTMLAnchorElement>(
      '[data-testid="training-watch-replay"]',
    )!;
    expect(link.textContent).toBe("Watch replay");
    expect(link.getAttribute("href")).toBe("/play/replay/1-1");
    expect(container.querySelector('[data-testid="training-replay-placeholder"]')).toBeNull();

    act(() =>
      root.render(
        <MatchProvider controller={createCurrentController()}>
          <MatchLifecycle
            seat="p1"
            botSeat="p2"
            onRematch={() => {}}
            onNewGame={() => {}}
            trainingReplay={null}
          />
        </MatchProvider>,
      ),
    );
    expect(container.querySelector('[data-testid="training-watch-replay"]')).toBeNull();
    expect(container.querySelector('[data-testid="training-replay-placeholder"]')).not.toBeNull();
  });

  it("shows no replay slot in a same-device match", () => {
    renderResult(undefined, false);
    expect(container.querySelector('[data-testid="game-result"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="training-replay-placeholder"]')).toBeNull();
    expect(container.querySelector('[data-testid="training-watch-replay"]')).toBeNull();
  });

  it("has no link when the training replay was not saved in this browser", async () => {
    act(() => root.render(<MatchHistory />));
    expect(container.querySelector('[data-testid="recent-match"]')).toBeNull();
  });
});

let mountedController: MatchController | null = null;
function createCurrentController(): MatchController {
  if (mountedController === null) throw new Error("controller not prepared");
  return mountedController;
}

// Prepara um controller já terminado para os rerenders do teste do slot.
beforeEach(() => {
  const controller = createPracticeController({ kind: "seed", seed: 1, setup: "auto" });
  const dispatch = (intent: IntentInput) => controller.dispatch(intent);
  dispatch({ type: "mulligan", seat: "p1", cardIds: [] });
  dispatch({ type: "mulligan", seat: "p2", cardIds: [] });
  dispatch({ type: "startGame", seat: controller.getState().turn.firstPlayer });
  dispatch({ type: "concede", seat: "p1" });
  mountedController = controller;
});

describe("Play history replay entries (#1425)", () => {
  const result = (id: string): MatchResult => ({
    id,
    endedAt: "2026-12-17T10:00:00.000Z",
    label: "Annie · Seed 3",
    deck: "Annie",
    opponent: "Garen",
    vs: "bot",
    seed: 3,
    winner: "p1",
    reason: "victory",
    turns: 9,
    href: "/practice?seed=3",
  });

  it("shows Watch replay only for matches whose replay stayed saved, and hides it when deleted", async () => {
    recordMatchResult(result("with-replay"));
    recordMatchResult(result("without-replay"));
    await saveTrainingReplay("with-replay", async () => ({ v: 1 }) as unknown as MatchReplay);
    let events = 0;
    const listener = () => (events += 1);
    window.addEventListener("riftbound-match-store-change", listener);
    act(() => root.render(<MatchHistory />));
    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="recent-watch-replay"]')).not.toBeNull(),
    );
    const links = [
      ...container.querySelectorAll<HTMLAnchorElement>('[data-testid="recent-watch-replay"]'),
    ];
    expect(links).toHaveLength(1);
    expect(links[0]!.textContent).toBe("Watch replay");
    expect(links[0]!.getAttribute("href")).toBe("/play/replay/with-replay");
    expect(links[0]!.getAttribute("aria-label")).toBe("Watch replay: Annie vs Garen");
    const rows = [...container.querySelectorAll<HTMLElement>('[data-testid="recent-match"]')];
    expect(rows[0]!.querySelector('[data-testid="recent-watch-replay"]')).toBeNull();
    expect(rows[1]!.querySelector('[data-testid="recent-watch-replay"]')).not.toBeNull();

    // Apagar o resultado apaga o replay e o botão some.
    const { deleteMatchResult } = await import("@/lib/sim/client/match-store");
    act(() => deleteMatchResult("with-replay"));
    await vi.waitFor(() =>
      expect(container.querySelector('[data-testid="recent-watch-replay"]')).toBeNull(),
    );
    await vi.waitFor(async () => expect(await listTrainingReplays()).toEqual([]));
    window.removeEventListener("riftbound-match-store-change", listener);
    expect(events).toBeGreaterThan(0);
  });
});

describe("persistMatch notifies replay saving and undo (#1425)", () => {
  const setup: PracticeSetup = { kind: "seed", seed: 3, vs: "bot" };

  it("reports the result id while saving, then deletes the replay when the match is undone", async () => {
    const real = createPracticeController(setup);
    const first: IntentInput =
      real.legalIntents("p1").find((intent) => intent.type === "mulligan") ??
      real.legalIntents("p1")[0]!;
    expect(real.dispatch(first).ok).toBe(true);
    const history = real.exportHistory();
    const live = real.getState();
    const finished = {
      ...live,
      status: { kind: "finished" as const, winner: "p1" as const, reason: "victory" as const },
    };
    let current: typeof live = finished;
    let applied = history.applied;
    const listeners = new Set<() => void>();
    const fake = {
      exportHistory: () => ({ ...history, applied }),
      getState: () => current,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as unknown as MatchController;

    const seen: Array<{ readonly id: string; readonly saving: Promise<void> } | null> = [];
    const stop = persistMatch(fake, {
      setup,
      onTrainingReplay: (record) => seen.push(record),
    });
    const saved = seen[0];
    expect(saved).not.toBeUndefined();
    expect(saved?.id).toBe(readMatchResults()[0]!.id);
    await saved!.saving;
    expect(await readTrainingReplay(saved!.id)).not.toBeNull();

    // Undo: a partida volta a não estar terminada e o resultado/replay somem.
    current = live;
    applied = Math.max(0, applied - 1);
    for (const listener of listeners) listener();
    expect(readMatchResults()).toEqual([]);
    expect(seen.at(-1)).toBeNull();
    await vi.waitFor(async () => expect(await readTrainingReplay(saved!.id)).toBeNull());
    expect(await listTrainingReplays()).toEqual([]);
    stop();
  });
});
