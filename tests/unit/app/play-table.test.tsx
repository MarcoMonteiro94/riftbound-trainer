// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { PlayTable } from "@/components/table/PlayTable";
import { cardInstanceId, type IntentInput } from "@/lib/sim/engine";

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
function render(controller: MatchController = createScenarioController("main-three-runes")) {
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <PlayTable />
      </MatchProvider>,
    ),
  );
  return controller;
}
function button(name: string) {
  const found = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (el) => el.getAttribute("aria-label")?.startsWith(name) || el.textContent === name,
  );
  expect(found, name).toBeDefined();
  return found!;
}
function click(name: string) {
  act(() => button(name).click());
}

it("selects a cost 2 unit, confirms at the Base and exhausts exactly 2 of 3 runes", () => {
  const c = render();
  click("Select a-unit-2");
  expect(
    c.getState().players.p2.base.filter((id) => c.getState().cards[cardInstanceId(id)]?.exhausted),
  ).toHaveLength(0);
  click("Play here: Your Base");
  const state = c.getState();
  expect(state.players.p2.base.some((id) => state.cards[id]?.defId === "a-unit-2")).toBe(true);
  const runes = state.players.p2.base.filter(
    (id) => DECK_DEFS[state.cards[id]!.defId]?.type === "rune",
  );
  expect(runes).toHaveLength(3);
  expect(runes.filter((id) => state.cards[id]?.exhausted)).toHaveLength(2);
});

it("names playable and unplayable hand cards with type, cost, state and a visible play badge", () => {
  render();
  const playable = button("Select a-unit-2");
  expect(playable.getAttribute("aria-label")).toBe(
    "Select a-unit-2, unit, cost 2, 2 Might, ready, playable",
  );
  expect(playable.parentElement?.querySelector('[data-testid="play-badge"]')?.textContent).toBe(
    "Play",
  );
  const unplayable = button("Select a-unit-6");
  expect(unplayable.getAttribute("aria-label")).toBe(
    "Select a-unit-6, unit, cost 5, 6 Might, ready, unplayable",
  );
  expect(unplayable.parentElement?.querySelector('[data-testid="play-badge"]')).toBeNull();
});

it("marks cost 5 units unplayable with 3 runes and explains on tap without playing", () => {
  const c = render();
  const before = c.getState();
  const expensive = button("Select a-unit-6");
  expect(expensive.getAttribute("aria-disabled")).toBe("true");
  expect(expensive.disabled).toBe(false);
  expect(expensive.title).toBe("Insufficient runes");
  act(() => expensive.click());
  expect(c.getState()).toBe(before);
  expect(container.querySelector('[aria-label^="Play here:"]')).toBeNull();
  expect(container.querySelector('[data-testid="card-detail"]')?.textContent).toContain(
    "Insufficient runes",
  );
});
it("highlights only the Base for a Base-only unit", () => {
  render();
  click("Select a-unit-2");
  expect(container.querySelectorAll('[aria-label^="Play here:"]')).toHaveLength(1);
  expect(button("Play here: Your Base")).toBeDefined();
  expect(container.querySelector('[aria-label="Battlefields"] button')).toBeNull();
});
it("dragging a unit to its Base uses the same payment", () => {
  const c = render();
  const values = new Map<string, string>();
  const dataTransfer = {
    setData: (key: string, value: string) => values.set(key, value),
    getData: (key: string) => values.get(key) ?? "",
  };
  const drag = (el: Element, type: string) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
    act(() => el.dispatchEvent(event));
  };
  drag(button("Select a-unit-2"), "dragstart");
  drag(button("Play here: Your Base"), "drop");
  const state = c.getState();
  expect(state.players.p2.base.filter((id) => state.cards[id]?.defId === "a-unit-2")).toHaveLength(
    1,
  );
  expect(
    state.players.p2.base.filter(
      (id) => DECK_DEFS[state.cards[id]!.defId]?.type === "rune" && state.cards[id]?.exhausted,
    ),
  ).toHaveLength(2);
});
it("confirms a spell onto the chain", () => {
  const c = render();
  click("Select a-reaction");
  expect(c.getState().chain.items).toHaveLength(0);
  click("Confirm play");
  expect(c.getState().chain.items).toHaveLength(1);
});
it("explains missing Priority and discards selection when the match changes", () => {
  const c = render();
  click("Select a-unit-2");
  act(() => {
    c.dispatch({ type: "endTurn", seat: "p2" });
  });
  expect(container.querySelector('[aria-label^="Play here:"]')).toBeNull();
  expect(button("Select a-unit-2").title).toBe("No Priority");
});
it("shows a rejected engine play without mutating the state", () => {
  const c = createScenarioController("main-three-runes");
  const before = c.getState();
  render({ ...c, dispatch: (intent) => c.dispatch({ ...intent, seat: "p1" }) });
  click("Select a-unit-2");
  click("Play here: Your Base");
  expect(c.getState()).toBe(before);
  const alert = container.querySelector('[role="alert"]');
  expect(alert?.textContent).toMatch(/\S/);
  expect(alert?.closest('[data-testid="play-action"]')).not.toBeNull();
  click("Dismiss");
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.querySelector('[data-testid="play-action"]')).toBeNull();
});

it("turns the prompt into one Play button by the card and cancels with Escape", () => {
  render();
  click("Select a-unit-2");
  const bar = container.querySelector('[data-testid="play-action"]');
  expect(bar).not.toBeNull();
  expect(bar?.querySelector('[role="status"]')?.textContent).toBe("Play a-unit-2?");
  // One main action (#536): Play, Choose runes only when there is a choice, and ✕; View
  // card stays in the bar on touch too (#1045), matching what the CSS shows.
  expect([...bar!.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual([
    "View card",
    "Choose runes",
    "Confirm play",
    "Cancel",
  ]);
  act(() => {
    bar!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  expect(container.querySelector('[data-testid="play-action"]')).toBeNull();
  expect(container.querySelectorAll('[aria-label^="Play here:"]')).toHaveLength(0);
});

it("a drag that starts from an already selected card still drops at the Base", () => {
  const c = render();
  click("Select a-unit-2");
  const values = new Map<string, string>();
  const dataTransfer = {
    setData: (key: string, value: string) => values.set(key, value),
    getData: (key: string) => values.get(key) ?? "",
  };
  const drag = (el: Element, type: string) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
    act(() => el.dispatchEvent(event));
  };
  drag(button("Select a-unit-2"), "dragstart");
  drag(button("Play here: Your Base"), "drop");
  const state = c.getState();
  expect(state.players.p2.base.filter((id) => state.cards[id]?.defId === "a-unit-2")).toHaveLength(
    1,
  );
});

it("highlights a battlefield the engine offers and plays the unit there", () => {
  const c = createScenarioController("main-three-runes");
  const unit = c
    .getState()
    .players.p2.hand.find((id) => c.getState().cards[id]?.defId === "a-unit-2")!;
  const battlefield = c.getState().battlefields[0]!.card;
  const sent: IntentInput[] = [];
  render({
    ...c,
    legalIntents: (seat) => [
      ...c.legalIntents(seat),
      {
        type: "playCard",
        seat: "p2",
        cardId: unit,
        location: { kind: "battlefield", id: battlefield },
      },
    ],
    dispatch: (intent) => {
      sent.push(intent);
      return { ok: true };
    },
  });
  click("Select a-unit-2");
  expect(container.querySelectorAll('[aria-label^="Play here:"]')).toHaveLength(2);
  act(() =>
    container.querySelector<HTMLButtonElement>('[aria-label="Battlefields"] button')!.click(),
  );
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    type: "playCard",
    location: { kind: "battlefield", id: battlefield },
  });
  expect((sent[0] as { payWith?: unknown[] }).payWith).toHaveLength(2);
});

describe("Chosen Champion in the Champion Zone", () => {
  const championZone = () => container.querySelector('[aria-label="Your Champion Zone"]')!;
  const championButton = () => championZone().querySelector<HTMLButtonElement>("button")!;

  it("is selectable when the engine offers it and plays to the Base with auto-pay", () => {
    const c = render(createScenarioController("champion-ready"));
    expect(championButton().getAttribute("aria-label")).toMatch(/^Select b-champion/);
    expect(championButton().disabled).toBe(false);
    act(() => championButton().click());
    expect(championButton().getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Play b-champion?");
    click("Play here: Your Base");
    const state = c.getState();
    expect(state.players.p2.championZone).toHaveLength(0);
    expect(state.players.p2.base.some((id) => state.cards[id]?.defId === "b-champion")).toBe(true);
    // b-champion costs 2 and [Mind]: auto-pay exhausts two runes and recycles a Mind rune.
    const runes = state.players.p2.base.filter(
      (id) => DECK_DEFS[state.cards[id]!.defId]?.type === "rune",
    );
    expect(runes).toHaveLength(2);
    expect(runes.filter((id) => state.cards[id]?.exhausted).length).toBeGreaterThanOrEqual(1);
    expect(championZone().textContent).toContain("Empty");
  });

  it("drags from the Champion Zone to the Base", () => {
    const c = render(createScenarioController("champion-ready"));
    const values = new Map<string, string>();
    const dataTransfer = {
      setData: (key: string, value: string) => values.set(key, value),
      getData: (key: string) => values.get(key) ?? "",
    };
    const drag = (el: Element, type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
      act(() => el.dispatchEvent(event));
    };
    drag(championButton(), "dragstart");
    drag(button("Play here: Your Base"), "drop");
    expect(c.getState().players.p2.championZone).toHaveLength(0);
  });

  it("is unplayable with the cost reason when the runes can't pay it", () => {
    const c = render(createScenarioController("main-phase"));
    const before = c.getState();
    expect(championButton().getAttribute("aria-disabled")).toBe("true");
    expect(championButton().disabled).toBe(false);
    expect(championButton().title).toBe("Insufficient runes");
    expect(championZone().querySelector("p")).toBeNull();
    act(() => championButton().click());
    expect(c.getState()).toBe(before);
  });

  it("is unplayable during a Showdown", () => {
    render(createScenarioController("showdown"));
    expect(championButton().getAttribute("aria-disabled")).toBe("true");
    expect(championButton().title).toBe("Not during a Showdown");
  });

  it("is disabled while a spell is on the chain", () => {
    render(createScenarioController("spell-on-chain"));
    expect(championButton().title).toBe("Only Reactions now");
  });

  it("explains missing Priority on the opponent's turn", () => {
    render(createScenarioController("opponent-turn"));
    expect(championButton().title).toBe("No Priority");
  });

  it("never makes the opponent's Champion Zone playable", () => {
    render(createScenarioController("champion-ready"));
    const theirs = container.querySelector('[aria-label="Opponent\'s Champion Zone"]')!;
    expect(theirs.querySelector('button[aria-label^="Select "]')).toBeNull();
    expect(theirs.querySelector("button[data-playable]")).toBeNull();
  });
});

function paymentToggles() {
  return [
    ...container.querySelectorAll<HTMLButtonElement>(
      'button[aria-label^="Exhaust "][aria-pressed]',
    ),
  ];
}

it("starts with auto-pay and exhausts the replacement rune from another domain", () => {
  const c = render(createScenarioController("main-two-domains"));
  click("Select a-unit-2");
  click("Choose runes");
  const toggles = paymentToggles();
  const unused = toggles.find((el) => el.getAttribute("aria-pressed") === "false")!;
  const replaced = toggles.find(
    (el) => el.getAttribute("aria-pressed") === "true" && el.textContent !== unused.textContent,
  )!;
  expect(toggles.filter((el) => el.getAttribute("aria-pressed") === "true")).toHaveLength(2);
  act(() => {
    replaced.click();
    unused.click();
  });
  const expected = paymentToggles()
    .filter((el) => el.getAttribute("aria-pressed") === "true")
    .map((el) => el.closest("li")!.getAttribute("data-rune-id"))
    .sort();
  click("Confirm play");
  const state = c.getState();
  expect(
    state.players.p2.base
      .filter(
        (id) => DECK_DEFS[state.cards[id]!.defId]?.type === "rune" && state.cards[id]!.exhausted,
      )
      .sort(),
  ).toEqual(expected);
});

it("keeps confirmation disabled until the selected runes cover the play", () => {
  const c = render(createScenarioController("main-two-domains"));
  const before = c.getState();
  click("Select a-unit-2");
  click("Choose runes");
  const selected = paymentToggles().find((el) => el.getAttribute("aria-pressed") === "true")!;
  act(() => selected.click());
  expect(button("Confirm play").disabled).toBe(true);
  click("Confirm play");
  expect(c.getState()).toBe(before);
  act(() => selected.click());
  expect(button("Confirm play").disabled).toBe(false);
});

it("exhausts a ready rune for Energy outside a play", () => {
  const c = render(createScenarioController("main-two-domains"));
  const rune = button("Exhaust ");
  const id = rune.closest("li")!.getAttribute("data-rune-id")!;
  act(() => rune.click());
  expect(c.getState().runePools.p2.energy).toBe(1);
  expect(c.getState().cards[cardInstanceId(id)]?.exhausted).toBe(true);
  expect(container.querySelector('[aria-label="You: Rune Pool"]')?.textContent).toContain(
    "Energy 1",
  );
});

it("shows restricted Rune Pool resources with the use they are limited to", () => {
  const c = render(createScenarioController("restricted-pool"));
  expect(c.getState().runePools.p1.restricted).toEqual([
    { only: "spells", energy: 2, power: {}, universal: 0 },
  ]);
  const pool = container.querySelector('[aria-label="You: Rune Pool"]');
  expect(pool?.textContent).toContain("Spells only");
  expect(pool?.textContent).toContain("Energy 2");
});

describe("playing from the Trash (#233)", () => {
  const trashZone = () =>
    container.querySelector<HTMLElement>('section[aria-label="Playable from Trash"]');
  const trashButton = () =>
    trashZone()?.querySelector<HTMLButtonElement>('button[aria-label^="Select a-flow"]') ?? null;

  it("offers a Flow card from the Trash, and only there", () => {
    const c = render(createScenarioController("flow-from-trash"));
    expect(c.getState().players.p2.trash.map((id) => c.getState().cards[id]!.defId)).toEqual([
      "a-flow",
    ]);
    expect(trashButton()).not.toBeNull();
    expect(trashButton()!.disabled).toBe(false);
    // The hand holds no a-flow now, so every "Select a-flow" button lives in the Trash zone.
    expect(container.querySelectorAll('button[aria-label^="Select a-flow"]')).toHaveLength(1);
    expect(container.querySelector('section[aria-label="Playable from Banishment"]')).toBeNull();
  });

  it("plays it like a hand card: select, confirm at its Flow cost, then it is banished", () => {
    const c = render(createScenarioController("flow-from-trash"));
    act(() => trashButton()!.click());
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Play a-flow?");
    act(() => button("Confirm play").click());
    const state = c.getState();
    expect(state.chain.items).toHaveLength(1);
    expect(state.chain.items[0]).toMatchObject({ playedVia: "flow" });
    // Flow cost [1]: the third rune, not another 2.
    const runes = state.players.p2.base.filter(
      (id) => DECK_DEFS[state.cards[id]!.defId]?.type === "rune",
    );
    expect(runes.filter((id) => state.cards[id]?.exhausted)).toHaveLength(3);
    expect(trashZone()).toBeNull();
    act(() => c.dispatch({ type: "passPriority", seat: "p2" }));
    act(() => c.dispatch({ type: "passPriority", seat: "p1" }));
    const after = c.getState();
    expect(after.players.p2.trash).toHaveLength(0);
    expect(after.players.p2.banishment.map((id) => after.cards[id]!.defId)).toEqual(["a-flow"]);
  });

  it("offers no rune choice when only one rune can pay, and cancels", () => {
    const c = render(createScenarioController("flow-from-trash"));
    const before = c.getState();
    act(() => trashButton()!.click());
    // One ready rune for a Flow cost of [1]: nothing to choose (#536).
    expect(container.querySelector('button[aria-label="Choose runes"]')).toBeNull();
    click("Cancel");
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(c.getState()).toBe(before);
  });

  it("offers nothing when the viewer has no Priority", () => {
    const c = render(createScenarioController("flow-from-trash"));
    act(() => c.dispatch({ type: "endTurn", seat: "p2" }));
    expect(trashZone()).toBeNull();
  });
});
