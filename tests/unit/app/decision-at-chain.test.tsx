// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import { ChainPanel } from "@/components/table/ChainPanel";
import { DecisionHost } from "@/components/table/DecisionHost";
import { decisionFromChain } from "@/components/table/decision-layout";
import type { PendingDecision } from "@/lib/sim/engine";

// #578: the optional effect of a resolving chain item is asked next to that
// item, names the card, and the chain's disabled Resolve steps aside meanwhile.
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

function render(controller: MatchController, node: "host" | "chain") {
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        {node === "host" ? (
          <DecisionHost seat="p1" defs={controller.defs} />
        ) : (
          <ChainPanel seat="p1" defs={controller.defs} />
        )}
      </MatchProvider>,
    ),
  );
  return controller;
}

describe("decisionFromChain (#578)", () => {
  it("is true for the optional effect of the resolving chain item", () => {
    const state = createScenarioController("decision-yes-no").getState();
    expect(state.chain.items.length).toBeGreaterThan(0);
    expect(decisionFromChain(state, state.pendingDecision)).toBe(true);
  });

  it("is false for a keyword's or a replacement's choice, another kind or an empty chain", () => {
    const state = createScenarioController("decision-yes-no").getState();
    const yesNo = state.pendingDecision!;
    const withParams = (params: PendingDecision["params"]): PendingDecision => ({
      ...yesNo,
      params: { ...yesNo.params, ...params },
    });
    expect(decisionFromChain(state, withParams({ keyword: "accelerate" }))).toBe(false);
    expect(decisionFromChain(state, withParams({ replacement: true }))).toBe(false);
    expect(decisionFromChain(state, { ...yesNo, kind: "chooseMode" })).toBe(false);
    expect(decisionFromChain({ ...state, chain: { ...state.chain, items: [] } }, yesNo)).toBe(
      false,
    );
    expect(decisionFromChain(state, null)).toBe(false);
  });
});

describe("optional effect prompt (#578)", () => {
  it("names the card that asks", () => {
    render(createScenarioController("decision-yes-no"), "host");
    const source = container.querySelector('[data-testid="decision-source"]');
    expect(source?.textContent).toContain("a-may-draw");
    expect(container.textContent).toContain("Use this optional effect?");
  });

  it("hides the chain's Resolve while the decision is open", () => {
    render(createScenarioController("decision-yes-no"), "chain");
    expect(container.querySelector('[data-testid="chain-action"]')).toBeNull();
  });

  it("keeps it, disabled, for the seat that waits on the other's decision", () => {
    render(createScenarioController("decision-opponent"), "chain");
    const action = container.querySelector<HTMLButtonElement>('[data-testid="chain-action"]');
    expect(action?.disabled).toBe(true);
  });

  it("keeps the chain's Pass/Resolve when nothing is pending", () => {
    render(createScenarioController("chain-stack"), "chain");
    expect(container.querySelector('[data-testid="chain-action"]')).not.toBeNull();
  });
});
