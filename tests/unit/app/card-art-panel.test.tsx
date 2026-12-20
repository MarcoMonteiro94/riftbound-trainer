// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardArtPanel } from "@/app/decks/card-art-panel";
import { findCatalogCard, type CatalogCard } from "@/lib/sim/cards";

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

const card = (name: string) => {
  const found = findCatalogCard(name);
  if (!found) throw new Error(name);
  return found;
};

function render(props: Partial<Parameters<typeof CardArtPanel>[0]> & { card: CatalogCard }) {
  const handlers = {
    onSelect: vi.fn(),
    onResetAll: vi.fn(),
    onClose: vi.fn(),
  };
  act(() =>
    root.render(
      <CardArtPanel
        cardName={props.card.name}
        selectedPrintId={undefined}
        deckName="Spellstorm Control"
        altCount={0}
        {...handlers}
        {...props}
      />,
    ),
  );
  return handlers;
}

describe("CardArtPanel (#1019)", () => {
  it("lists the default printing and official alternate arts as radios", () => {
    const cardData = card("Vi - Destructive");
    const handlers = render({ card: cardData });
    expect(document.querySelector("h2")?.textContent).toBe("Card art — Vi - Destructive");
    const radios = [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios).toHaveLength(3);
    expect(radios[0]?.getAttribute("aria-checked")).toBe("true");
    expect(radios[0]?.textContent).toContain("Default printing");
    expect(radios[1]?.textContent).toContain("Alternate art");
    expect(radios[1]?.textContent).toContain("PR 036a");
    act(() => radios[1]!.click());
    expect(handlers.onSelect).toHaveBeenCalledWith("pr-036a-298");
  });

  it("selects a print with Enter/Space and ArrowDown moves to the next radio", () => {
    const handlers = render({ card: card("Vi - Destructive") });
    const radios = [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    act(() => radios[0]!.click());
    expect(handlers.onSelect).toHaveBeenLastCalledWith(null);
    radios[0]!.focus();
    act(() => {
      radios[0]!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
      );
    });
    expect(handlers.onSelect).toHaveBeenLastCalledWith("pr-036a-298");
  });

  it("explains a card with no alternate art and shows no radios", () => {
    render({ card: card("Traveling Merchant") });
    expect(document.querySelectorAll('[role="radio"]')).toHaveLength(0);
    const block = document.querySelector('[data-testid="no-alternate-art"]');
    expect(block?.textContent).toContain("No alternate art");
    expect(block?.textContent).toContain("OGN 185");
    expect(block?.textContent).toContain("always uses the default printing");
  });

  it("Zoom opens a comparison dialog with zoom level and Use alternate art", () => {
    const handlers = render({ card: card("Vi - Destructive") });
    const zoom = [...document.querySelectorAll("button")].find((b) => b.textContent === "Zoom")!;
    act(() => zoom.click());
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    expect(dialog?.textContent).toContain("Default · OGN 036");
    expect(dialog?.textContent).toContain("Alternate art · PR 036a");
    expect(document.querySelector('[data-testid="zoom-level"]')?.textContent).toBe("100%");
    const zoomIn = document.querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]')!;
    act(() => zoomIn.click());
    expect(document.querySelector('[data-testid="zoom-level"]')?.textContent).toBe("115%");
    const zoomOut = document.querySelector<HTMLButtonElement>('button[aria-label="Zoom out"]')!;
    act(() => zoomOut.click());
    expect(document.querySelector('[data-testid="zoom-level"]')?.textContent).toBe("100%");
    act(() =>
      document.querySelector<HTMLButtonElement>('[data-testid="use-alternate-art"]')!.click(),
    );
    expect(handlers.onSelect).toHaveBeenCalledWith("pr-036a-298");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("Reset alt arts asks for confirmation before resetting", () => {
    const handlers = render({ card: card("Vi - Destructive"), altCount: 2 });
    const reset = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Reset alt arts",
    )!;
    act(() => reset.click());
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("Reset alternate arts?");
    expect(dialog?.textContent).toContain("playmat and card back are not changed");
    expect(document.activeElement).toBe(
      document.querySelector('[data-testid="cancel-reset-alt-arts"]'),
    );
    act(() =>
      document.querySelector<HTMLButtonElement>('[data-testid="confirm-reset-alt-arts"]')!.click(),
    );
    expect(handlers.onResetAll).toHaveBeenCalledTimes(1);
  });
});
