// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { PickProvider } from "@/components/table/pick-interaction";
import { PracticeDecisionSection } from "@/app/practice/practice-decision";
import { createMatchController, createScenarioController } from "@/lib/sim/client";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards";
import type { CardDefinitionMap, GameState, PendingDecision } from "@/lib/sim/engine";
import {
  decisionCollapsedQuestion,
  decisionQuestion,
  decisionSourceName,
  decisionTokenStep,
} from "@/components/table/MainActionBand";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  container.setAttribute("data-testid", "match-table");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const quickDecision = (params: PendingDecision["params"]): PendingDecision => ({
  id: "dc1" as PendingDecision["id"],
  seat: "p1",
  kind: "chooseLocation",
  options: ["base", "bf1"],
  params,
  resume: {},
});

const tokenDefs = {
  ...TOKEN_DEFINITIONS,
  bf1: { id: "bf1", name: "Void Gate", type: "battlefield" },
} as unknown as CardDefinitionMap;

const tokenView = {
  battlefields: [{ card: "bf1" }],
  cards: { bf1: { defId: "bf1" } },
  chain: { items: [], resolvingItem: null },
  pendingTriggers: [],
} as unknown as GameState;

describe("collapsed decision copy (#1419)", () => {
  it("asks the chosen Location in the same words as the centre band", () => {
    const decision = quickDecision({
      play: true,
      token: "token:Tentacle",
      tokenIndex: 1,
      tokenTotal: 2,
    });
    expect(decisionQuestion(tokenView, tokenDefs, decision, "p1", "Bot")).toBe(
      "Choose Base or Void Gate.",
    );
    expect(decisionTokenStep(tokenDefs, decision)).toBe("Tentacle 1 of 2");
    expect(
      decisionTokenStep(tokenDefs, { ...decision, params: { ...decision.params, tokenIndex: 2 } }),
    ).toBe("Tentacle 2 of 2");
    expect(
      decisionTokenStep(tokenDefs, {
        ...decision,
        params: { play: true, token: "token:Tentacle", tokenIndex: 1, tokenTotal: 1 },
      }),
    ).toBeNull();
    expect(decisionTokenStep(tokenDefs, { ...decision, params: {} })).toBeNull();
  });

  it("names the replacement source, with or without a Chain, and Decision without one", () => {
    const starView = {
      cards: { c1: { defId: "star" } },
      chain: { items: [{ id: "i1", sourceId: "c1" }], resolvingItem: "i1" },
      pendingTriggers: [],
    } as unknown as GameState;
    const defs = {
      star: { id: "star", name: "Falling Star" },
    } as unknown as CardDefinitionMap;
    const replacement = {
      ...quickDecision({ replacement: true, replacementSource: "Sett - The Boss" }),
      kind: "yesNo",
      options: [true, false],
    } as unknown as PendingDecision;
    expect(decisionSourceName(starView, defs, replacement)).toBe("Sett - The Boss");
    expect(
      decisionSourceName(
        { ...starView, chain: { items: [], resolvingItem: null } } as unknown as GameState,
        defs,
        replacement,
      ),
    ).toBe("Sett - The Boss");
    expect(
      decisionSourceName(starView, defs, {
        ...replacement,
        params: { replacement: true, replacementSource: null },
      }),
    ).toBeNull();
    expect(
      decisionSourceName(starView, defs, {
        ...replacement,
        kind: "chooseMode",
        params: { replacement: true, replacementOrder: true, replacementSources: ["A", "B"] },
      }),
    ).toBeNull();
  });

  it("drops the repeated card name from the question and capitalizes it", () => {
    expect(
      decisionCollapsedQuestion("Annie - Dark Child", "Annie - Dark Child: ready up to 2 runes"),
    ).toBe("Ready up to 2 runes");
    expect(decisionCollapsedQuestion("Up from the Deep", "Choose Base or Void Gate.")).toBe(
      "Choose Base or Void Gate.",
    );
  });

  it("asks combat damage with the panel's words", () => {
    const controller = createScenarioController("guardian-angel");
    const state = controller.getState();
    expect(state.pendingDecision?.kind).toBe("assignCombatDamage");
    expect(decisionQuestion(state, controller.defs, state.pendingDecision!, "p1", "Bot")).toBe(
      "Assign combat damage",
    );
  });

  it("names the asking card, never a hidden card", () => {
    const view = {
      cards: { c1: { defId: "up" } },
      chain: { items: [{ id: "i1", sourceId: "c1" }], resolvingItem: "i1" },
      pendingTriggers: [],
    } as unknown as GameState;
    const defs = { up: { id: "up", name: "Up from the Deep" } } as unknown as CardDefinitionMap;
    expect(decisionSourceName(view, defs, quickDecision({ play: true }))).toBe("Up from the Deep");
    expect(
      decisionSourceName(
        { ...view, cards: {} } as unknown as GameState,
        defs,
        quickDecision({ play: true }),
      ),
    ).toBeNull();
    expect(
      decisionSourceName(view, defs, quickDecision({ source: "hidden-id", play: true })),
    ).toBeNull();
    expect(
      decisionSourceName(
        { ...view, cards: {}, chain: { items: [], resolvingItem: null } } as unknown as GameState,
        defs,
        quickDecision({ source: "hidden-id", play: true }),
      ),
    ).toBeNull();
  });

  it("shows the card and the question in the minimized practice bar and in its accessible name", () => {
    const controller = createScenarioController("annie-ready-runes-late");
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <PickProvider seat="p1">
            <PracticeDecisionSection seat="p1" setupOpen={false} />
          </PickProvider>
        </MatchProvider>,
      ),
    );
    const minimize = document.querySelector<HTMLButtonElement>(
      '[data-testid="decision"] button[aria-label="Minimize"]',
    );
    expect(minimize).not.toBeNull();
    act(() => minimize!.click());
    const bar = document.querySelector<HTMLElement>('[data-testid="decision"]');
    expect(bar?.dataset.collapsed).toBe("true");
    expect(bar?.textContent).toContain("Annie - Dark Child");
    expect(bar?.textContent).toContain("Ready up to 2 runes");
    expect(bar?.textContent).not.toContain("Annie - Dark Child: ready up to 2 runes");
    const show = bar?.querySelector<HTMLButtonElement>('button[aria-label^="Show decision"]');
    expect(show).not.toBeNull();
    expect(show!.getAttribute("aria-label")).toContain("Annie - Dark Child, Ready up to 2 runes");
    expect(show!.getAttribute("aria-label")).not.toContain("Dark Child: ready");
  });

  it("titles a replacement with its own source card, not the event's Chain card", () => {
    const base = createScenarioController("replacement-enter-ready");
    const play = base
      .legalIntents("p1")
      .find((intent) => intent.type === "playCard" && intent.location !== undefined)!;
    expect(base.dispatch(play).ok).toBe(true);
    const state = base.getState();
    const controller = createMatchController({
      config: base.config!,
      defs: base.defs,
      viewer: "p1",
      baselineState: {
        ...state,
        pendingDecision: {
          ...state.pendingDecision!,
          params: {
            replacement: true,
            replacementSource: "Sett - The Boss",
            replacementTarget: { id: "c81", name: "Vanguard Sergeant" },
            replacementSave: true,
          },
        },
      },
    });
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <PickProvider seat="p1">
            <PracticeDecisionSection seat="p1" setupOpen={false} />
          </PickProvider>
        </MatchProvider>,
      ),
    );
    const minimize = document.querySelector<HTMLButtonElement>(
      '[data-testid="decision"] button[aria-label="Minimize"]',
    );
    expect(minimize).not.toBeNull();
    act(() => minimize!.click());
    const bar = document.querySelector<HTMLElement>('[data-testid="decision"]')!;
    expect(bar.dataset.collapsed).toBe("true");
    expect(bar.textContent).toContain("Sett - The Boss");
    expect(bar.textContent).toContain("Save Vanguard Sergeant with Sett - The Boss?");
  });

  it("falls back to the Decision title when a replacement has no source", () => {
    const base = createScenarioController("replacement-enter-ready");
    const play = base
      .legalIntents("p1")
      .find((intent) => intent.type === "playCard" && intent.location !== undefined)!;
    expect(base.dispatch(play).ok).toBe(true);
    const state = base.getState();
    const controller = createMatchController({
      config: base.config!,
      defs: base.defs,
      viewer: "p1",
      baselineState: {
        ...state,
        pendingDecision: {
          ...state.pendingDecision!,
          params: { replacement: true },
        },
      },
    });
    expect(controller.getState().pendingDecision?.kind).toBe("yesNo");
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <PickProvider seat="p1">
            <PracticeDecisionSection seat="p1" setupOpen={false} />
          </PickProvider>
        </MatchProvider>,
      ),
    );
    const minimize = document.querySelector<HTMLButtonElement>(
      '[data-testid="decision"] button[aria-label="Minimize"]',
    );
    expect(minimize).not.toBeNull();
    act(() => minimize!.click());
    const bar = document.querySelector<HTMLElement>('[data-testid="decision"]');
    expect(bar?.textContent).toContain("Decision");
    expect(bar?.textContent).toContain("Apply the replacement effect?");
    expect(bar?.textContent).not.toContain("Decision: Apply");
  });
});
