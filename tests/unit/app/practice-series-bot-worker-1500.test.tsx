// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PracticeSession } from "@/app/practice/practice-session";
import { DEFAULT_HOT_SEAT_PREFS } from "@/app/practice/practice-controls";
import type { BotWorkerRequest } from "@/lib/sim/client/bot-protocol";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// O Master guarda plano e pool no worker: cada jogo da série precisa do seu `init` (#1500).
const workers: FakeWorker[] = [];
class FakeWorker {
  readonly sent: BotWorkerRequest[] = [];
  terminated = false;
  onmessage: unknown = null;
  onerror: unknown = null;
  constructor() {
    workers.push(this);
  }
  postMessage(message: BotWorkerRequest) {
    this.sent.push(message);
  }
  terminate() {
    this.terminated = true;
  }
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  workers.length = 0;
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal("Worker", FakeWorker);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
const click = async (name: string | RegExp) => {
  const button = [...document.querySelectorAll("button")].find((b) =>
    typeof name === "string" ? b.textContent === name : name.test(b.textContent ?? ""),
  );
  expect(button, `button ${name}`).toBeDefined();
  act(() => button!.click());
  await settle();
};
/** Espera o bot pedir a primeira jogada do jogo na mesa. */
async function chooses(count: number): Promise<FakeWorker> {
  for (let i = 0; i < 100; i++) {
    const worker = workers[count - 1];
    if (worker?.sent.some((message) => message.type === "choose")) return worker;
    await settle();
  }
  throw new Error(`the bot of game ${count} never chose`);
}

it("starts the Master of each game of a best of 3 with its own init", async () => {
  act(() =>
    root.render(
      <PracticeSession
        setup={{ kind: "seed", seed: 7, vs: "bot", level: "mestre", bestOf: 3 }}
        onNewGame={() => {}}
        prefs={{ ...DEFAULT_HOT_SEAT_PREFS, skipBotDelay: true }}
        onPrefsChange={() => {}}
      />,
    ),
  );
  const first = await chooses(1);
  expect(first.sent[0]!.type).toBe("init");

  await click("Concede");
  await click("Concede game");
  act(() => document.querySelector<HTMLButtonElement>('[data-testid="series-continue"]')!.click());
  await settle();
  await click(/^(Keep my deck|Ready)$/);

  const second = await chooses(2);
  expect(first.terminated).toBe(true);
  expect(second).not.toBe(first);
  expect(second.sent[0]!.type).toBe("init");
}, 60_000);
