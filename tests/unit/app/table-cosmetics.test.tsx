// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController, buildTableView } from "@/lib/sim/client";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { PlayTable } from "@/components/table/PlayTable";
import { CosmeticsProvider } from "@/components/table/cosmetics-context";
import { Card } from "@/components/table/Card";
import { DEFAULT_SEAT_COSMETICS } from "@/lib/cosmetics";
import type { CardView } from "@/lib/sim/client";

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

describe("table cosmetics and alt art (#1019)", () => {
  it("applies per-seat playmat and card back to the board", () => {
    const controller = createScenarioController("main-three-runes");
    const cosmetics = {
      p1: { playmat: "playmat-fury", cardback: "cardback-chaos" },
      p2: { playmat: "playmat-calm", cardback: "cardback-mind" },
    } as const;
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <PlayTable seat="p1" cosmetics={cosmetics} />
        </MatchProvider>,
      ),
    );
    const you = container.querySelector('[data-area="you"]');
    const opponent = container.querySelector('[data-area="opponent"]');
    expect(you?.getAttribute("data-playmat")).toBe("playmat-fury");
    expect(you?.getAttribute("data-cardback")).toBe("cardback-chaos");
    expect(opponent?.getAttribute("data-playmat")).toBe("playmat-calm");
    expect(opponent?.getAttribute("data-cardback")).toBe("cardback-mind");
    expect(container.querySelector('[aria-label="Your playmat"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Opponent playmat"]')).not.toBeNull();
    const style = (you as HTMLElement).style;
    expect(style.getPropertyValue("--playmat-dark")).toContain("playmat-fury.svg");
    expect(style.getPropertyValue("--playmat-light")).toContain("playmat-fury-light.svg");
    expect(style.getPropertyValue("--cardback-tex")).toContain("cardback-chaos.svg");
    // Opponent hidden hand cards use their owner's card back, never a card name.
    const hidden = [...container.querySelectorAll('[data-hidden="true"]')];
    expect(hidden.length).toBeGreaterThan(0);
    for (const card of hidden) {
      expect(card.getAttribute("aria-label")).toBe("Hidden card");
      expect(card.getAttribute("data-cardback")).toBe("cardback-mind");
      expect((card as HTMLElement).style.getPropertyValue("--cardback-tex")).toContain(
        "cardback-mind.svg",
      );
    }
  });

  it("defaults every seat to Archive Gold when no cosmetics are provided", () => {
    const controller = createScenarioController("main-three-runes");
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <PlayTable seat="p1" />
        </MatchProvider>,
      ),
    );
    expect(container.querySelector('[data-area="you"]')?.getAttribute("data-playmat")).toBe(
      "playmat-archive-gold",
    );
    expect(container.querySelector('[data-area="opponent"]')?.getAttribute("data-cardback")).toBe(
      "cardback-archive-gold",
    );
  });

  it("shows the chosen alt art on visible cards and never on hidden ones", () => {
    const controller = createScenarioController("main-three-runes");
    const state = controller.getState();
    const p1CardId = state.players.p1.hand[0] ?? state.players.p1.base[0]!;
    const p1Name = DECK_DEFS[state.cards[p1CardId]!.defId]!.name;
    const p2CardId = state.players.p2.hand[0]!;
    const p2Name = DECK_DEFS[state.cards[p2CardId]!.defId]!.name;
    const altP1 = "https://images.rifthunt.com/cards/large/front/pr/036a/vi-destructive.webp";
    const hiddenAltP2 = "https://images.rifthunt.com/cards/large/front/ogn/999/hidden-secret.webp";
    const projected = controller.getView("p1");
    const table = buildTableView(projected, controller.defs, "p1", undefined, {
      cosmetics: {
        p1: { playmat: "playmat-body", cardback: "cardback-body" },
        p2: DEFAULT_SEAT_COSMETICS,
      },
      cardArts: { p1: { [p1Name]: altP1 }, p2: { [p2Name]: hiddenAltP2 } },
    });
    expect(table.you.cosmetics?.playmat).toBe("playmat-body");
    const visible = [...table.you.hand, ...table.you.base].find((card) => card.name === p1Name);
    expect(visible?.imageUrl).toBe(altP1);
    for (const hidden of table.opponent.hand) {
      expect(hidden.hidden).toBe(true);
      expect(hidden.imageUrl).toBeNull();
      expect(JSON.stringify(hidden)).not.toContain("hidden-secret");
    }
    expect(JSON.stringify(table)).not.toContain("hidden-secret");
  });

  it("renders a Facedown card as the owner's card back with its generic label", () => {
    const facedown: CardView = {
      id: "c1",
      hidden: false,
      facedown: true,
      name: "Gust",
      type: "spell",
      domains: ["chaos"],
      energyCost: 1,
      powerCost: [],
      might: null,
      damage: 0,
      exhausted: false,
      stunned: false,
      buffs: 0,
      keywords: [],
      owner: "p1",
      controller: "p1",
      imageUrl: null,
      rulesText: [],
      label: "Gust, spell, cost 1, ready, facedown",
    };
    act(() =>
      root.render(
        <CosmeticsProvider bySeat={{ p1: { playmat: "playmat-fury", cardback: "cardback-order" } }}>
          <Card card={facedown} />
        </CosmeticsProvider>,
      ),
    );
    const el = container.querySelector('[data-facedown="true"]');
    expect(el?.getAttribute("aria-label")).toContain("facedown");
    expect(el?.getAttribute("data-cardback")).toBe("cardback-order");
    expect(el?.querySelector("img")).toBeNull();
    expect(el?.textContent).toBe("");
  });
});
