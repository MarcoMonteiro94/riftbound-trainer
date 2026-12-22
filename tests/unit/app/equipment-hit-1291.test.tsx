// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AbilityCard,
  AbilityContext,
  type AbilityInteraction,
} from "@/components/table/ability-interaction";
import type { CardView } from "@/lib/sim/client";

// #1291/#1297: the attached Equipment band may keep its visual place over the
// unit, but the centre must still reach the unit's own control (Move/Choose/
// Abilities). The stacking context on an equipped AbilityHost must not trap it,
// and a battlefield AbilityHost button must not inherit pointer-events: none.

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
  document.body.innerHTML = "";
});

const card = (over: Partial<CardView> = {}): CardView => ({
  id: "c1",
  hidden: false,
  name: "Azir - Ascendant",
  type: "unit",
  domains: ["calm"],
  energyCost: 6,
  powerCost: [],
  might: { printed: 6, effective: 6 },
  damage: 0,
  exhausted: true,
  stunned: false,
  buffs: 0,
  keywords: [],
  owner: "p1",
  controller: "p1",
  imageUrl: null,
  rulesText: [],
  label: "Azir - Ascendant, unit, cost 6, 6 Might, exhausted",
  ...over,
});

const ability: AbilityInteraction = {
  optionsOf: () => [
    { key: "a", label: "Activate: Action · Azir - Ascendant", short: "Activate", parts: [] },
  ],
  activate: vi.fn(),
  selected: null,
  toggle: vi.fn(),
};

const stripCss = (file: string) =>
  readFileSync(path.resolve(__dirname, "../../..", file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");

describe("Equipment hit target (#1291)", () => {
  it("renders the equipped marker on the ability host so its centre strip can stack above tags", () => {
    act(() =>
      root.render(
        <AbilityContext.Provider value={ability}>
          <AbilityCard card={card({ equipped: [card({ id: "g1", type: "gear" })] })}>
            <span>card</span>
          </AbilityCard>
        </AbilityContext.Provider>,
      ),
    );
    const host = container.querySelector<HTMLElement>('[data-testid="ability-card"]')!;
    expect(host.getAttribute("data-equipped")).toBe("true");
    expect(host.querySelector("button")?.getAttribute("aria-label")).toMatch(/^Abilities of /);
  });

  it("keeps the centre strip on action controls above the attached band but not on the inert View button", () => {
    const css = stripCss("src/components/table/table.module.css");
    expect(css).toMatch(
      /\.cardSlot\[data-equipped\] > button:not\(\.cardViewButton\)::after, \.cardSlot\[data-equipped\] > div > button::after \{ content: ""; position: absolute; top: 50%; left: 50%; z-index: 4; width: 12px; height: 6px; transform: translate\(-50%, -50%\); border-radius: var\(--radius-sm\); background: transparent; pointer-events: auto; \}/,
    );
    const play = stripCss("src/components/table/play.module.css");
    expect(play).toMatch(
      /li\[data-equipped\] > \.cardButton:not\(:disabled\):not\(\[aria-disabled="true"\]\), li\[data-equipped\] > \* > \.cardButton:not\(:disabled\):not\(\[aria-disabled="true"\]\) \{ transform: none; top: -2px; \}/,
    );
    const abilityCss = stripCss("src/components/table/ability.module.css");
    expect(abilityCss).toMatch(/\.abilityHost\[data-equipped="true"\] \{ z-index: auto; \}/);
  });
});

describe("battlefield ability button (#1297)", () => {
  it("lets the AbilityHost button take pointer events inside the battlefield card slot", () => {
    const css = stripCss("src/components/table/table.module.css");
    expect(css).toMatch(
      /\.bfUnits \.cardSlot \{ pointer-events: none; \} \.bfUnits \.cardSlot > button, \.bfUnits \.cardSlot > a, \.bfUnits \.cardSlot > \.card \{ pointer-events: auto; \} \.bfUnits \.cardSlot > div > button \{ pointer-events: auto; \}/,
    );
  });
});
