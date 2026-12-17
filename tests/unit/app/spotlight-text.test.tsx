// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { SpotlightText } from "@/app/spotlight-text";
import { getCardCatalog } from "@/lib/sim/cards";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mount(rulesText: readonly string[]) {
  const el = document.createElement("div");
  const root = createRoot(el);
  act(() => root.render(<SpotlightText card={{ rulesText }} />));
  return { el, unmount: () => act(() => root.unmount()) };
}

describe("Card of the day rules text (#665)", () => {
  it("renders with the card-detail renderer: keyword in bold, symbol as icon", () => {
    const { el } = mount(["[Action][>] :rb_exhaust:: Draw 1. (Play on your turn.)"]);
    expect(el.querySelector("[data-testid=card-text]")).not.toBeNull();
    expect(el.querySelector("strong")?.textContent).toBe("Action");
    expect(el.querySelector('[role="img"][aria-label="Exhaust"]')).not.toBeNull();
    expect(el.textContent).not.toMatch(/[[\]]/);
  });

  it("no catalog card renders raw markup", () => {
    for (const card of getCardCatalog()) {
      const { el, unmount } = mount(card.rulesText);
      expect(el.textContent ?? "", card.name).not.toMatch(/\[Action\]|\[\(|[[\]]|:rb_/);
      unmount();
    }
  });
});
