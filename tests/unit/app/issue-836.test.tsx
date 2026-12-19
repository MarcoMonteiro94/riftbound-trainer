// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController } from "@/lib/sim/client";
import { DecisionHost } from "@/components/table/DecisionHost";
import { OpponentNameProvider } from "@/components/table/opponent-name";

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

const button = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (el) => el.textContent === name,
  );

describe("#836: choosePlayer names the other seat Bot against the bot", () => {
  it("shows You and Bot in a bot match", () => {
    const controller = createScenarioController("decision-choose-player");
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <OpponentNameProvider value="Bot">
            <DecisionHost seat="p1" defs={controller.defs} />
          </OpponentNameProvider>
        </MatchProvider>,
      ),
    );
    const panel = container.querySelector('[aria-label="Choose a player"]')!;
    expect(panel.textContent).toContain("Choose a player.");
    expect(button("Bot")).toBeDefined();
    expect(button("You")).toBeDefined();
    expect(panel.textContent).not.toContain("Opponent");
    act(() => button("Bot")!.click());
    expect(controller.getLog().at(-1)!.intent).toMatchObject({
      type: "decide",
      seat: "p1",
      answer: "p2",
    });
  });

  it("keeps Opponent in hot-seat", () => {
    const controller = createScenarioController("decision-choose-player");
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <OpponentNameProvider value="Opponent">
            <DecisionHost seat="p1" defs={controller.defs} />
          </OpponentNameProvider>
        </MatchProvider>,
      ),
    );
    expect(button("Opponent")).toBeDefined();
    expect(button("Bot")).toBeUndefined();
    expect(container.textContent).not.toContain("Bot");
  });
});
