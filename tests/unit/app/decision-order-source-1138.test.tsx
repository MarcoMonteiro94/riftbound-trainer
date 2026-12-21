// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import { DecisionHost } from "@/components/table/DecisionHost";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  cardInstanceId,
  chainItemId,
  type CardDefinitionMap,
  type ChainItem,
  type GameState,
  type PendingDecision,
} from "@/lib/sim/engine";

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

const def = (name: string) => toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});
const defsOf = (names: readonly string[]): CardDefinitionMap =>
  Object.fromEntries(names.map((name) => [def(name).id, def(name)]));

/**
 * #1138: the DecisionHost renders a chooseObjects cost prompt after two triggers of
 * the same player were ordered together (`orderItems`). Both items are pending; the
 * heading names the oldest pending item (Nasus), not the newest on the Chain.
 */
describe("DecisionHost chooseObjects source with ordered triggers (#1138)", () => {
  it("shows 'Nasus - Curator of the Sands: ready up to 2 runes'", () => {
    const base = createScenarioController("main-phase");
    const nasus = def("Nasus - Curator of the Sands");
    const empyrean = def("The Empyrean");
    const rune = def("Mind Rune");
    const cards = {
      ...base.getState().cards,
      "nasus-card": { defId: nasus.id },
      "empyrean-card": { defId: empyrean.id },
      "rune-card": { defId: rune.id },
      "rune-card-2": { defId: rune.id },
    } as unknown as GameState["cards"];
    const chain: GameState["chain"] = {
      items: [
        {
          id: chainItemId("i1"),
          kind: "ability",
          controller: "p1",
          status: "pending",
          sourceId: cardInstanceId("nasus-card"),
          abilityId: "onHighCostPlay",
          origin: "triggered",
        },
        {
          id: chainItemId("i2"),
          kind: "ability",
          controller: "p1",
          status: "pending",
          sourceId: cardInstanceId("empyrean-card"),
          abilityId: "onPlay",
          origin: "triggered",
        },
      ] as unknown as readonly ChainItem[],
      priority: null,
      passes: [],
    };
    const pending = {
      id: "d1",
      seat: "p1",
      kind: "chooseObjects",
      options: [cardInstanceId("rune-card"), cardInstanceId("rune-card-2")],
      params: { min: 0, max: 2, action: "ready" },
      resume: {},
    } as unknown as PendingDecision;
    const view: GameState = {
      ...base.getView("p1"),
      cards,
      chain,
      pendingDecision: pending,
    };
    const defs: CardDefinitionMap = {
      ...base.defs,
      ...defsOf(["Nasus - Curator of the Sands", "The Empyrean", "Mind Rune"]),
    };
    const controller: MatchController = {
      ...base,
      defs,
      getState: () => view,
      getView: () => view,
    };
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <DecisionHost seat="p1" defs={defs} />
        </MatchProvider>,
      ),
    );
    const lead = container.querySelector("form p")?.textContent ?? "";
    expect(lead).toBe("Nasus - Curator of the Sands: ready up to 2 runes");
    expect(container.textContent).not.toContain("The Empyrean: ready up to 2 runes");
  });
});
