// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BotStatus } from "@/app/practice/bot-status";
import { createScenarioController } from "@/lib/sim/client";
import { MatchProvider } from "@/lib/sim/client/react";
import type { IntentInput } from "@/lib/sim/engine";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const tick = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

describe("BotStatus error retry (#276)", () => {
  it("shows Retry bot turn on a worker failure and retries the bot's move", async () => {
    const controller = createScenarioController("opponent-turn");
    const endTurn = controller
      .legalIntents("p2")
      .find((intent): intent is IntentInput => intent.type === "endTurn");
    expect(endTurn).toBeDefined();
    let fails = true;
    const detach = controller.attachBot("p2", {
      choose: () => {
        if (fails) {
          fails = false;
          return Promise.reject(new Error("The bot worker failed."));
        }
        return Promise.resolve(endTurn!);
      },
      cancel: () => {},
    });
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <BotStatus viewer="p1" bot="p2" />
        </MatchProvider>,
      ),
    );
    await tick();
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("The bot couldn't play: The bot worker failed.");
    const retry = container.querySelector<HTMLButtonElement>('[data-testid="bot-retry"]');
    expect(retry?.textContent).toBe("Retry bot turn");
    act(() => retry!.click());
    await tick();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(controller.getBotError()).toBeNull();
    expect(controller.getState().turn.turnPlayer).toBe("p1");
    detach();
  });
});
