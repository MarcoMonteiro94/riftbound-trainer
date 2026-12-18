// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardImage } from "@/components/cards";
import { Card } from "@/components/table/Card";
import type { CardView } from "@/lib/sim/client";

// #763: battlefield prints that ship as a portrait file (content turned 90°) are
// turned upright wherever the art is drawn, and a hover preview never stays over a
// pending decision.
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
const pointer = (target: Element, type: string, init: object = {}) =>
  act(() => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(event, "pointerType", { value: "mouse" });
    target.dispatchEvent(event);
  });

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  for (const { el, root } of mounted.splice(0)) {
    act(() => root.unmount());
    el.remove();
  }
  document.body.innerHTML = "";
});

async function loaded(img: HTMLImageElement, width: number, height: number) {
  Object.defineProperty(img, "naturalWidth", { value: width, configurable: true });
  Object.defineProperty(img, "naturalHeight", { value: height, configurable: true });
  // next/image calls onLoad after a decode promise.
  await act(async () => void img.dispatchEvent(new Event("load")));
}

describe("battlefield art turned upright (#763)", () => {
  it("turns a landscape frame whose file is portrait", async () => {
    const el = render(
      <CardImage src="https://x/dais.webp" sizes="160px" landscape alt="Emperor's Dais" />,
    );
    expect(el.querySelector('[data-testid="card-art-frame"]')!.getAttribute("data-turned")).toBe(
      null,
    );
    await loaded(el.querySelector("img")!, 744, 1039);
    expect(el.querySelector('[data-testid="card-art-frame"]')!.getAttribute("data-turned")).toBe(
      "true",
    );
  });

  it("leaves a landscape file and any portrait card alone", async () => {
    const wide = render(<CardImage src="https://x/gate.webp" sizes="160px" landscape />);
    await loaded(wide.querySelector("img")!, 1039, 744);
    expect(wide.querySelector("[data-turned]")).toBeNull();
    const tall = render(<CardImage src="https://x/unit.webp" sizes="160px" />);
    await loaded(tall.querySelector("img")!, 744, 1039);
    expect(tall.querySelector("[data-turned]")).toBeNull();
  });
});

const view: CardView = {
  id: "c1",
  hidden: false,
  name: "Azir - Sovereign",
  type: "unit",
  domains: ["order"],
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
  imageUrl: "https://x/a.png",
  rulesText: ["Accelerate."],
  label: "Azir - Sovereign",
};

describe("hover preview and pending decisions (#763)", () => {
  it("closes the hover preview when it would cover the pending decision", () => {
    const decision = document.createElement("section");
    decision.setAttribute("data-testid", "decision");
    decision.setAttribute("data-preview-avoid", "true");
    document.body.append(decision);
    // The preview and the decision share the same box.
    const box = { left: 0, top: 0, right: 300, bottom: 400, width: 300, height: 400 };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      ...box,
      x: 0,
      y: 0,
      toJSON: () => box,
    });
    const card = render(<Card card={view} />).querySelector('[role="img"]')!;
    pointer(card, "pointerover");
    act(() => void vi.advanceTimersByTime(400));
    expect(document.querySelector('[data-testid="card-preview"]')).toBeNull();
  });

  it("still opens when no decision is pending", () => {
    const card = render(<Card card={view} />).querySelector('[role="img"]')!;
    pointer(card, "pointerover");
    act(() => void vi.advanceTimersByTime(400));
    expect(document.querySelector('[data-testid="card-preview"]')).not.toBeNull();
  });
});
