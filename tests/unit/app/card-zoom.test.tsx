// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Card } from "@/components/table/Card";
import { ChainPanel } from "@/components/table/ChainPanel";
import { DecisionHost } from "@/components/table/DecisionHost";
import { PlayerArea } from "@/components/table/PlayerArea";
import { ViewCardButton, type PreviewCard } from "@/components/cards";
import { MatchLifecycle } from "@/app/practice/match-lifecycle";
import { TurnLog } from "@/app/practice/turn-log";
import { createPracticeController } from "@/app/practice/practice-params";
import { MatchProvider } from "@/lib/sim/client/react";
import {
  createScenarioController,
  type CardView,
  type MatchController,
  type PlayerView,
} from "@/lib/sim/client";

// #725: every visible card opens large by click or tap, without playing,
// selecting or picking it. The fixture cards are not printed cards, so the
// catalog lookup gives every name a printed face here (the real lookup has its
// own test in catalog-preview.test.ts).
vi.mock("@/components/cards/catalog-preview", () => ({
  catalogPreview: (name: string) => ({
    name,
    typeLine: "Spell",
    imageUrl: null,
    rulesText: [`Rules of ${name}.`],
  }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: { el: HTMLElement; root: ReturnType<typeof createRoot> }[] = [];
const render = (node: React.ReactNode) => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  mounted.push({ el, root });
  act(() => root.render(node));
  return el;
};
afterEach(() => {
  for (const { el, root } of mounted.splice(0)) {
    act(() => root.unmount());
    el.remove();
  }
  document.body.innerHTML = "";
});

/** jsdom has no PointerEvent: a MouseEvent of the same type with a pointerType. */
const pointer = (target: Element, type: string, pointerType: string, init: object = {}) =>
  act(() => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    target.dispatchEvent(event);
  });
/** A real click of that pointer: down, up, then a click with detail 1. */
const clickWith = (target: Element, pointerType: string) => {
  pointer(target, "pointerdown", pointerType, { clientX: 5, clientY: 5 });
  pointer(target, "pointerup", pointerType, { clientX: 5, clientY: 5 });
  act(() => void target.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
};
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const escape = () =>
  act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
const view = (label: string) =>
  document.querySelector<HTMLButtonElement>(`button[aria-label="View ${label}"]`);

const card = (over: Partial<CardView> = {}): CardView => ({
  id: "c1",
  hidden: false,
  name: "Incinerate",
  type: "spell",
  domains: ["fury"],
  energyCost: 2,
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
  rulesText: ["Deal 3 to a unit."],
  label: "Incinerate",
  ...over,
});

describe("View action (ViewCardButton)", () => {
  const printed: PreviewCard = { name: "Void Gate", imageUrl: null, rulesText: ["Bonus Damage."] };

  it("opens the large card as a dialog; Esc closes it", () => {
    render(<ViewCardButton card={printed} />);
    act(() => view("Void Gate")!.click());
    expect(dialog()?.getAttribute("aria-label")).toBe("Void Gate, large preview");
    expect(dialog()!.textContent).toContain("Bonus Damage.");
    escape();
    expect(dialog()).toBeNull();
  });

  it("closes with a tap outside (the backdrop) and with the close button", () => {
    render(<ViewCardButton card={printed} />);
    act(() => view("Void Gate")!.click());
    act(() => dialog()!.click());
    expect(dialog()).toBeNull();
    act(() => view("Void Gate")!.click());
    act(() => dialog()!.querySelector<HTMLButtonElement>('[aria-label="Close preview"]')!.click());
    expect(dialog()).toBeNull();
  });

  it("is not offered for a card the player cannot see", () => {
    const el = render(<ViewCardButton card={null} />);
    expect(el.querySelector("button")).toBeNull();
  });

  it("an unknown card keeps the art it wraps, without a button", () => {
    const el = render(
      <ViewCardButton card={null}>
        <span data-testid="art">art</span>
      </ViewCardButton>,
    );
    expect(el.querySelector('[data-testid="art"]')).not.toBeNull();
    expect(el.querySelector("button")).toBeNull();
  });
});

describe("board cards on the desktop: a click opens an inert card", () => {
  it("a mouse click on a card that is no control opens it large", () => {
    const el = render(<Card card={card()} />);
    clickWith(el.querySelector('[role="img"]')!, "mouse");
    expect(dialog()?.getAttribute("aria-label")).toBe("Incinerate, large preview");
    escape();
    expect(dialog()).toBeNull();
  });

  it("a click on a card inside a control keeps its play or select, without a dialog", () => {
    const onClick = vi.fn();
    const el = render(
      <button type="button" onClick={onClick}>
        <Card card={card()} />
      </button>,
    );
    clickWith(el.querySelector('[role="img"]')!, "mouse");
    expect(onClick).toHaveBeenCalledOnce();
    expect(dialog()).toBeNull();
  });

  it("a tap keeps the phone behaviour (peek, long press for the dialog)", () => {
    const el = render(<Card card={card()} />);
    clickWith(el.querySelector('[role="img"]')!, "touch");
    expect(dialog()).toBeNull();
  });

  it("a Facedown card does not open", () => {
    const el = render(<Card card={card({ hidden: true, label: "Facedown card" })} />);
    const face = el.querySelector('[role="img"]')!;
    clickWith(face, "mouse");
    expect(dialog()).toBeNull();
  });
});

describe("setup: battlefield pick, Legend and Champion, mulligan", () => {
  function setup(): MatchController {
    const controller = createPracticeController({ kind: "seed", seed: 3, setup: "interactive" });
    render(
      <MatchProvider controller={controller}>
        <MatchLifecycle botSeat="p2" />
      </MatchProvider>,
    );
    return controller;
  }

  it("every battlefield option opens large without picking it", () => {
    const controller = setup();
    const before = controller.getState();
    const options = [...document.querySelectorAll<HTMLElement>("[data-battlefield-index]")];
    expect(options).toHaveLength(3);
    for (const option of options) {
      const name = option.textContent!;
      const eye = option.closest("li")!.querySelector<HTMLButtonElement>("[data-view-card]")!;
      expect(eye.getAttribute("aria-label")).toBe(`View ${name}`);
      act(() => eye.click());
      expect(dialog()?.getAttribute("aria-label")).toBe(`${name}, large preview`);
      escape();
    }
    expect(controller.getState()).toBe(before);
    expect(document.querySelector('[data-testid="battlefield-pick"]')).not.toBeNull();
  });

  it("the opponent's secret pick does not close a battlefield opened large", () => {
    const controller = setup();
    act(() => document.querySelector<HTMLButtonElement>("[data-view-card]")!.click());
    expect(dialog()).not.toBeNull();
    act(() => void controller.dispatch({ type: "chooseBattlefield", seat: "p2", index: 0 }));
    expect(controller.getState().setup?.picked.p2).toBe(true);
    expect(dialog()).not.toBeNull();
  });

  it("a long press on a battlefield option opens it instead of picking it", () => {
    vi.useFakeTimers();
    try {
      const controller = setup();
      const before = controller.getState();
      const option = document.querySelector<HTMLElement>("[data-battlefield-index='0']")!;
      pointer(option, "pointerdown", "touch", { clientX: 5, clientY: 5 });
      act(() => void vi.advanceTimersByTime(700));
      pointer(option, "pointerup", "touch", { clientX: 5, clientY: 5 });
      act(() => void option.click());
      expect(dialog()).not.toBeNull();
      expect(controller.getState()).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows both Legends and Champions before the match, each one opens large", () => {
    const controller = setup();
    const group = document.querySelector('[role="group"][aria-label="Legends and Champions"]')!;
    expect(group.textContent).toContain("You");
    expect(group.textContent).toContain("Opponent");
    const views = [...group.querySelectorAll<HTMLButtonElement>("[data-view-card]")];
    const state = controller.getState();
    const names = (["p1", "p2"] as const).flatMap((seat) =>
      [state.players[seat].legendZone[0], state.players[seat].championZone[0]]
        .filter((id) => id !== undefined && id !== null)
        .map((id) => controller.defs[state.cards[id!]!.defId]!.name),
    );
    expect(views.map((b) => b.getAttribute("aria-label"))).toEqual(names.map((n) => `View ${n}`));
    act(() => views[0]!.click());
    expect(dialog()?.getAttribute("aria-label")).toBe(`${names[0]}, large preview`);
  });

  it("a mulligan card opens large without toggling it", () => {
    const controller = createPracticeController({ kind: "seed", seed: 1, setup: "auto" });
    render(
      <MatchProvider controller={controller}>
        <MatchLifecycle />
      </MatchProvider>,
    );
    const hand = document.querySelector('[aria-label="Opening hand"]')!;
    const eye = hand.querySelector<HTMLButtonElement>("[data-view-card]")!;
    expect(eye).not.toBeNull();
    act(() => eye.click());
    expect(dialog()).not.toBeNull();
    escape();
    expect(hand.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
  });
});

describe("chain, decisions, log and the revealed Main Deck", () => {
  it("a chain item opens its card large", () => {
    const controller = createScenarioController("spell-on-chain");
    render(
      <MatchProvider controller={controller}>
        <ChainPanel seat="p1" defs={controller.defs} />
      </MatchProvider>,
    );
    const items = document.querySelector('[aria-label="Chain items"]')!;
    act(() => items.querySelector<HTMLButtonElement>("[data-view-card]")!.click());
    expect(dialog()?.textContent).toContain("Rules of a-spell.");
  });

  it("the card asking a decision opens large", () => {
    const controller = createScenarioController("decision-yes-no");
    const before = controller.getState();
    render(
      <MatchProvider controller={controller}>
        <DecisionHost seat="p1" defs={controller.defs} />
      </MatchProvider>,
    );
    const source = document.querySelector('[data-testid="decision-source"]')!;
    act(() => source.querySelector<HTMLButtonElement>("[data-view-card]")!.click());
    expect(dialog()?.textContent).toContain("Rules of a-may-draw.");
    expect(controller.getState()).toBe(before);
  });

  it("a looked-at card opens large without selecting it", () => {
    const controller = createScenarioController("decision-look-top");
    render(
      <MatchProvider controller={controller}>
        <DecisionHost seat="p1" defs={controller.defs} />
      </MatchProvider>,
    );
    const eyes = [...document.querySelectorAll<HTMLButtonElement>("[data-view-card]")].filter(
      (b) => b.closest('[data-testid="decision-source"]') === null,
    );
    expect(eyes.length).toBeGreaterThan(0);
    act(() => eyes[0]!.click());
    expect(dialog()).not.toBeNull();
    escape();
    expect(document.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
  });

  it("a card name pinned in the log offers View", () => {
    const c = createScenarioController("main-three-runes");
    render(
      <MatchProvider controller={c}>
        <TurnLog viewer="p2" bot={null} />
      </MatchProvider>,
    );
    const state = c.getState();
    const cardId = state.players.p2.hand.find((id) => state.cards[id]!.defId === "a-unit-2")!;
    const intent = c
      .legalIntents("p2")
      .find((i) => i.type === "playCard" && i.cardId === cardId && i.location?.kind === "base")!;
    act(() => void c.dispatch(intent));
    expect(view("a-unit-2")).toBeNull();
    const name = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "a-unit-2",
    )!;
    act(() => name.click());
    act(() => view("a-unit-2")!.click());
    expect(dialog()?.textContent).toContain("Rules of a-unit-2.");
  });

  it("a card of a revealed Main Deck opens large", () => {
    const player = fill({
      mainDeck: [card({ id: "m1", name: "Top Card", label: "Top Card" })],
      mainDeckCount: 1,
    });
    render(<PlayerArea player={player} />);
    act(() => document.querySelector<HTMLButtonElement>('[data-pile="main-deck"]')!.click());
    act(() => view("Top Card")!.click());
    expect(
      document.querySelector('[data-testid="card-preview-backdrop"]')?.getAttribute("aria-label"),
    ).toBe("Top Card, large preview");
  });
});

/** A PlayerView with no cards but the given ones. */
function fill(over: Partial<PlayerView>): PlayerView {
  return {
    seat: "p1",
    isViewer: true,
    title: "You",
    points: 0,
    legend: null,
    champion: [],
    base: [],
    runes: [],
    pool: {
      energy: 0,
      universal: 0,
      power: { fury: 0, calm: 0, mind: 0, body: 0, chaos: 0, order: 0 },
    },
    hand: [],
    mainDeckCount: 30,
    mainDeck: null,
    runeDeckCount: 12,
    runeDeckCard: null,
    trash: [],
    banishmentCount: 0,
    banishment: [],
    ...over,
  };
}
