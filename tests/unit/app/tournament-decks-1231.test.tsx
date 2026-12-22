// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashState, SEATS, type IntentInput } from "@/lib/sim/engine";
import { cardIdOf } from "@/lib/sim/cards";
import {
  practiceMatchSetup,
  readActiveMatch,
  readMatchResults,
  type MatchController,
  type SavedPracticeDeck,
} from "@/lib/sim/client";
import { createMemoryBackend } from "@/lib/offline/idb";
import { readDeckSnapshot, saveDeckSnapshot } from "@/lib/offline/store";
import {
  createPersistedController,
  persistMatch,
  practiceMatchKey,
} from "@/app/practice/practice-persistence";
import {
  createPracticeController,
  parsePracticeParams,
  practiceDeckName,
  practiceSetupHref,
  practiceSourceLabel,
  practiceTitle,
  rematchHref,
  type PracticeSetup,
} from "@/app/practice/practice-params";
import { PracticeControls, DEFAULT_HOT_SEAT_PREFS } from "@/app/practice/practice-controls";
import { MatchHistory } from "@/app/play/match-history";
import { playTournamentDecks } from "@/app/play/play-decks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function advance(controller: MatchController, times: number): void {
  for (let i = 0; i < times; i++) {
    const seat = SEATS.find((s) =>
      controller.legalIntents(s).some((intent) => intent.type !== "concede"),
    )!;
    const options = controller.legalIntents(seat).filter((intent) => intent.type !== "concede");
    const intent: IntentInput =
      options.find((o) => o.type === "mulligan" && o.cardIds.length === 0) ??
      options.find((o) => o.type === "playCard") ??
      options[0]!;
    expect(controller.dispatch(intent).ok).toBe(true);
  }
}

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

describe("tournament decks in practice (#1231)", () => {
  const setup: PracticeSetup = {
    kind: "seed",
    seed: 5,
    vs: "hotseat",
    setup: "auto",
    decks: { p1: "azir-emperor-of-the-sands", p2: "kennen-heart-of-the-tempest" },
  };

  it("accepts the tournament deck ids in the query string and names them", () => {
    expect(
      parsePracticeParams(
        new URLSearchParams(
          "seed=5&p1=azir-emperor-of-the-sands&p2=kennen-heart-of-the-tempest&vs=hotseat",
        ),
      ),
    ).toEqual({
      kind: "seed",
      seed: 5,
      vs: "hotseat",
      decks: { p1: "azir-emperor-of-the-sands", p2: "kennen-heart-of-the-tempest" },
    });
    expect(practiceDeckName("azir-emperor-of-the-sands")).toBe("Azir – Emperor of the Sands");
    expect(practiceDeckName("diana-scorn-of-the-moon")).toBe("Diana – Scorn of the Moon");
    expect(practiceTitle(setup)).toBe("Azir – Emperor of the Sands");
    expect(practiceSourceLabel(setup)).toBe("Azir – Emperor of the Sands · Seed 5");
  });

  it("creates the match with each side's real legend and every card defined", () => {
    const controller = createPracticeController(setup);
    const state = controller.getState();
    const legend = (seat: "p1" | "p2") => state.cards[state.players[seat].legendZone[0]!]!.defId;
    expect(legend("p1")).toBe(cardIdOf("Azir - Emperor of the Sands"));
    expect(legend("p2")).toBe(cardIdOf("Kennen - Heart of the Tempest"));
    for (const card of Object.values(state.cards)) {
      expect(controller.defs[card.defId], card.defId).toBeDefined();
    }
  });

  it("persists the active match with both deck ids, resumes it on reload and keeps them on rematch", () => {
    const first = createPersistedController(setup);
    const stop = persistMatch(first, { setup });
    advance(first, 6);
    stop();
    const saved = readActiveMatch()!;
    expect(saved.key).toBe(practiceMatchKey(setup));
    expect(saved.key).toContain("azir-emperor-of-the-sands");
    expect(saved.key).toContain("kennen-heart-of-the-tempest");
    expect(saved.deck).toBe("Azir – Emperor of the Sands");
    expect(saved.label).toBe("Azir – Emperor of the Sands · Seed 5");
    expect(saved.href).toContain("p1=azir-emperor-of-the-sands");
    expect(saved.href).toContain("p2=kennen-heart-of-the-tempest");

    const reloaded = createPersistedController(setup);
    expect(hashState(reloaded.getState())).toBe(hashState(first.getState()));
    expect(reloaded.getHistory().total).toBe(first.getHistory().total);
  });

  it("records the result with the tournament deck names and keeps them in the Rematch link", () => {
    const controller = createPersistedController(setup);
    persistMatch(controller, {
      setup,
      now: () => new Date("2026-12-21T12:00:00.000Z"),
    });
    advance(controller, 2);
    expect(controller.dispatch({ type: "concede", seat: "p2" }).ok).toBe(true);
    const [result] = readMatchResults();
    expect(result).toMatchObject({
      deck: "Azir – Emperor of the Sands",
      opponent: "Kennen – Heart of the Tempest",
      seed: 5,
    });
    expect(result!.href).toBe(practiceSetupHref(setup));
    const rematch = rematchHref(result!.href);
    expect(rematch).not.toContain("seed=");
    expect(rematch).toContain("p1=azir-emperor-of-the-sands");
    expect(rematch).toContain("p2=kennen-heart-of-the-tempest");
    expect(parsePracticeParams(new URLSearchParams(`seed=9&${rematch.split("?")[1]!}`))).toEqual({
      kind: "seed",
      seed: 9,
      vs: "hotseat",
      setup: "auto",
      decks: { p1: "azir-emperor-of-the-sands", p2: "kennen-heart-of-the-tempest" },
    });
    act(() => root.render(<MatchHistory />));
    const row = container.querySelector<HTMLElement>("[data-testid=recent-match]")!;
    expect(row.querySelector("[data-testid=recent-match-title]")?.textContent).toBe(
      "Azir – Emperor of the Sands vs Kennen – Heart of the Tempest",
    );
  });

  it("offers tournament decks in the practice deck selector", () => {
    const onDecksChange = vi.fn();
    act(() =>
      root.render(
        <PracticeControls
          seat="p1"
          vs="hotseat"
          onSeatChange={() => undefined}
          prefs={DEFAULT_HOT_SEAT_PREFS}
          onPrefsChange={() => undefined}
          seeded={{ seed: 5, decks: { p1: "annie", p2: "garen" } }}
          onDecksChange={onDecksChange}
        />,
      ),
    );
    const select = container.querySelector<HTMLSelectElement>("#practice-deck-p1")!;
    expect(
      [...select.querySelectorAll("optgroup")].map((group) => group.getAttribute("label")),
    ).toEqual(["Starters", "Tournament decks"]);
    const options = [...select.querySelectorAll<HTMLOptionElement>("option")];
    expect(options.map((option) => option.value)).toContain("diana-scorn-of-the-moon");
    act(() => {
      select.value = "diana-scorn-of-the-moon";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onDecksChange).toHaveBeenCalledWith({
      p1: "diana-scorn-of-the-moon",
      p2: "garen",
    });
  });

  it("keeps saved decks in their own selector group and names them", () => {
    const starter = practiceMatchSetup(1, { p1: "annie", p2: "garen" });
    const saved: SavedPracticeDeck = {
      id: "saved-1",
      name: "My saved",
      list: starter.config.players.p1,
      defs: starter.defs,
      unscriptedCount: 0,
    };
    expect(practiceDeckName("saved-1", [saved])).toBe("My saved");
    act(() =>
      root.render(
        <PracticeControls
          seat="p1"
          vs="hotseat"
          onSeatChange={() => undefined}
          prefs={DEFAULT_HOT_SEAT_PREFS}
          onPrefsChange={() => undefined}
          seeded={{ seed: 5, decks: { p1: "annie", p2: "garen" }, savedDecks: [saved] }}
          onDecksChange={() => undefined}
        />,
      ),
    );
    const select = container.querySelector<HTMLSelectElement>("#practice-deck-p1")!;
    expect(
      [...select.querySelectorAll("optgroup")].map((group) => group.getAttribute("label")),
    ).toEqual(["Starters", "Tournament decks", "Saved decks"]);
    expect(select.querySelector('optgroup[label="Saved decks"]')?.textContent).toContain(
      "My saved",
    );
  });

  it("round-trips tournament deck views in the offline deck snapshot", async () => {
    const decks = playTournamentDecks();
    const backend = createMemoryBackend();
    await saveDeckSnapshot(decks, backend, 1000);
    const snapshot = await readDeckSnapshot(backend);
    expect(snapshot?.decks).toEqual(decks);
    expect(snapshot?.decks[0]?.kind).toBe("tournament");
    expect(snapshot?.decks[0]?.tournament?.event).toBe("Las Vegas Regional Championship 2026");
  });
});
