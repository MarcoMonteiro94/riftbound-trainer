// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/auth/profile", () => ({
  getViewer: async () => ({
    user: { id: "u1", email: "player@riftbound.gg", displayName: "Player" },
    profile: null,
    premium: false,
  }),
}));
import HomePage from "@/app/page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function linksByHref(href: string): HTMLAnchorElement[] {
  return [...container.querySelectorAll<HTMLAnchorElement>("a")].filter(
    (link) => link.getAttribute("href") === href,
  );
}

describe("landing play priority (#1026)", () => {
  it("leads with Online 1v1 in the hero, Play band and play tiles", async () => {
    const page = await HomePage();
    act(() => root.render(page));
    const heroPrimary = container.querySelector<HTMLAnchorElement>(
      '[data-testid="landing-primary-cta"]',
    )!;
    expect(heroPrimary.getAttribute("href")).toBe("/online");
    expect(heroPrimary.textContent).toContain("Play online");
    expect(
      container.querySelector('[data-testid="landing-secondary-cta"]')?.getAttribute("href"),
    ).toBe("/cards");

    const band = container.querySelector('[data-testid="landing-online-teaser"]');
    expect(band?.getAttribute("href")).toBe("/online");
    expect(band?.textContent).toContain("Play online");
    expect(
      container.querySelector('[data-testid="landing-modes-link"]')?.getAttribute("href"),
    ).toBe("/play");

    const tiles = [
      ...container.querySelectorAll<HTMLAnchorElement>('[data-testid="landing-play-tile"]'),
    ];
    expect(tiles.map((tile) => tile.getAttribute("href"))).toEqual([
      "/online",
      "/practice?vs=bot",
      "/decks/new",
      "/practice?vs=hotseat",
    ]);
    expect(tiles[0]!.textContent).toContain("Online 1v1");
    expect(tiles[0]!.textContent).toContain("Find a match");

    const ctaBand = container.querySelector('[aria-labelledby="cta-title"]')!;
    expect(
      [...ctaBand.querySelectorAll<HTMLAnchorElement>("a")].map((link) =>
        link.getAttribute("href"),
      ),
    ).toEqual(["/online", "/practice?vs=bot"]);
    expect(linksByHref("/online").length).toBeGreaterThanOrEqual(4);
  });
});
