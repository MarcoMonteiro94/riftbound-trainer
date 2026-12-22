// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let pathname = "/play";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/app/login/actions", () => ({ signOutAction: vi.fn() }));

import { SiteShell } from "@/components/shell/SiteShell";
import { COSMETICS_ENABLED } from "@/lib/cosmetics";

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

function links(scope: ParentNode = container): HTMLAnchorElement[] {
  return [...scope.querySelectorAll<HTMLAnchorElement>("a")];
}

function linkByText(scope: ParentNode, text: string): HTMLAnchorElement {
  const link = links(scope).find((candidate) => candidate.textContent?.trim() === text);
  expect(link, text).toBeDefined();
  return link!;
}

const SIGNED_IN = { email: "player@riftbound.gg", displayName: "Player One", premium: false };
const NON_BETA = { ...SIGNED_IN, email: "new@riftbound.gg", beta: false };

describe("SiteShell global navigation (S9, #1107)", () => {
  it("links You, Stats and Leaderboard in the desktop sidebar and marks the active route", () => {
    pathname = "/stats";
    act(() => root.render(<SiteShell viewer={SIGNED_IN}>content</SiteShell>));
    const sidebar = container.querySelector('[data-testid="site-sidebar"]')!;
    for (const [label, href] of [
      ["You", "/you"],
      ["Stats", "/stats"],
      ["Leaderboard", "/leaderboard"],
    ] as const) {
      const link = linkByText(sidebar, label);
      expect(link.getAttribute("href")).toBe(href);
      const box = link.getBoundingClientRect();
      expect(box.height).toBeGreaterThanOrEqual(0);
    }
    expect(linkByText(sidebar, "Stats").getAttribute("aria-current")).toBe("page");
    expect(linkByText(sidebar, "You").hasAttribute("aria-current")).toBe(false);
    expect(linkByText(sidebar, "Leaderboard").hasAttribute("aria-current")).toBe(false);
    const header = container.querySelector('[data-testid="site-header"]')!;
    expect(header.textContent).toContain("Stats");
  });

  it("marks You active on /you and on a match detail sub-route", () => {
    for (const route of ["/you", "/you/matches/abc"]) {
      pathname = route;
      act(() => root.render(<SiteShell viewer={SIGNED_IN}>content</SiteShell>));
      const sidebar = container.querySelector('[data-testid="site-sidebar"]')!;
      expect(linkByText(sidebar, "You").getAttribute("aria-current")).toBe("page");
      expect(linkByText(sidebar, "Stats").hasAttribute("aria-current")).toBe(false);
      const tabs = container.querySelector('[data-testid="mobile-tab-bar"]')!;
      expect(linkByText(tabs, "You").getAttribute("href")).toBe("/you");
      expect(linkByText(tabs, "You").getAttribute("aria-current")).toBe("page");
    }
  });

  it("points the mobile You tab to /you when signed in without adding tabs", () => {
    pathname = "/leaderboard";
    act(() => root.render(<SiteShell viewer={SIGNED_IN}>content</SiteShell>));
    const tabs = container.querySelector('[data-testid="mobile-tab-bar"]')!;
    expect(links(tabs).map((link) => link.textContent?.trim())).toEqual([
      "Home",
      "Cards",
      "Play",
      "Decks",
      "You",
    ]);
    expect(linkByText(tabs, "You").getAttribute("href")).toBe("/you");
    const sidebar = container.querySelector('[data-testid="site-sidebar"]')!;
    expect(linkByText(sidebar, "Leaderboard").getAttribute("aria-current")).toBe("page");
  });

  it("marks exactly the current route with aria-current=page in the sidebar", () => {
    const labels = [
      "Home",
      "Play",
      "Cards",
      "Decks",
      "You",
      "Stats",
      "Leaderboard",
      "Feedback",
      ...(COSMETICS_ENABLED ? ["Cosmetics"] : []),
    ];
    const routes = [
      ["/", "Home"],
      ["/play", "Play"],
      ["/online", "Play"],
      ["/cards", "Cards"],
      ["/decks", "Decks"],
      ["/you", "You"],
      ["/stats", "Stats"],
      ["/leaderboard", "Leaderboard"],
      ["/feedback", "Feedback"],
      ...(COSMETICS_ENABLED ? [["/cosmetics", "Cosmetics"]] : []),
    ] as const;
    for (const [route, activeLabel] of routes) {
      pathname = route;
      act(() => root.render(<SiteShell viewer={SIGNED_IN}>content</SiteShell>));
      const sidebar = container.querySelector('[data-testid="site-sidebar"]')!;
      const navLinks = links(sidebar).filter((link) =>
        labels.includes(link.textContent?.trim() ?? ""),
      );
      expect(navLinks).toHaveLength(labels.length);
      const current = navLinks.filter((link) => link.getAttribute("aria-current") === "page");
      expect(
        current.map((link) => link.textContent?.trim()),
        route,
      ).toEqual([activeLabel]);
      const cosmetics = sidebar.querySelector<HTMLAnchorElement>('[data-testid="shell-cosmetics"]');
      if (!COSMETICS_ENABLED) {
        expect(cosmetics).toBeNull();
      } else if (activeLabel === "Cosmetics") {
        expect(cosmetics?.getAttribute("aria-current")).toBe("page");
        expect(cosmetics?.className).toContain("sideLinkActive");
      } else {
        expect(cosmetics?.hasAttribute("aria-current")).toBe(false);
        expect(cosmetics?.className).not.toContain("sideLinkActive");
      }
    }
  });

  it("hides You, Stats and Leaderboard from the nav for non-beta accounts (#1209)", () => {
    pathname = "/play";
    act(() => root.render(<SiteShell viewer={NON_BETA}>content</SiteShell>));
    const sidebar = container.querySelector('[data-testid="site-sidebar"]')!;
    for (const label of ["You", "Stats", "Leaderboard"]) {
      expect(
        links(sidebar).find((link) => link.textContent?.trim() === label),
        label,
      ).toBeUndefined();
    }
    expect(linkByText(sidebar, "Home").getAttribute("href")).toBe("/");
    expect(linkByText(sidebar, "Play").getAttribute("href")).toBe("/play");
    const tabs = container.querySelector<HTMLElement>('[data-testid="mobile-tab-bar"]')!;
    expect(links(tabs).map((link) => link.textContent?.trim())).toEqual([
      "Home",
      "Cards",
      "Play",
      "Decks",
    ]);
    expect(links(tabs).find((link) => link.textContent?.trim() === "You")).toBeUndefined();
    expect(tabs.style.getPropertyValue("--tab-count")).toBe("4");
    for (const link of links(container)) {
      const href = link.getAttribute("href") ?? "";
      expect(href === "/you" || href.startsWith("/you/")).toBe(false);
      expect(href === "/stats").toBe(false);
      expect(href === "/leaderboard").toBe(false);
    }
  });

  it("gives mobile signed-in accounts a labeled /account entry while keeping the desktop sign out (#1234)", () => {
    for (const viewer of [SIGNED_IN, NON_BETA]) {
      pathname = "/play";
      act(() => root.render(<SiteShell viewer={viewer}>content</SiteShell>));
      const account = container.querySelector<HTMLAnchorElement>(
        '[data-testid="shell-account-mobile"]',
      )!;
      expect(account, "mobile account link").not.toBeNull();
      expect(account.getAttribute("href")).toBe("/account");
      expect(account.getAttribute("aria-label")).toBe("Account");
      expect(account.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
      const sidebar = container.querySelector('[data-testid="site-sidebar"]')!;
      expect(sidebar.querySelector('[data-testid="shell-account"]')).not.toBeNull();
      expect(sidebar.querySelector('[data-testid="shell-sign-out"]')).not.toBeNull();
    }
  });

  it("does not show the mobile account link to guests", () => {
    pathname = "/play";
    act(() => root.render(<SiteShell viewer={null}>content</SiteShell>));
    expect(container.querySelector('[data-testid="shell-account-mobile"]')).toBeNull();
  });

  it("redirects guests through login and never exposes protected hrefs", () => {
    pathname = "/play";
    act(() => root.render(<SiteShell viewer={null}>content</SiteShell>));
    const sidebar = container.querySelector('[data-testid="site-sidebar"]')!;
    for (const [label, next] of [
      ["You", "/you"],
      ["Stats", "/stats"],
      ["Leaderboard", "/leaderboard"],
    ] as const) {
      const link = linkByText(sidebar, label);
      expect(link.getAttribute("href")).toBe(`/login?next=${encodeURIComponent(next)}`);
    }
    const tabs = container.querySelector('[data-testid="mobile-tab-bar"]')!;
    expect(linkByText(tabs, "You").getAttribute("href")).toBe(
      `/login?next=${encodeURIComponent("/you")}`,
    );
    for (const link of links()) {
      const href = link.getAttribute("href") ?? "";
      expect(href === "/you" || href.startsWith("/you/")).toBe(false);
      expect(href === "/stats").toBe(false);
      expect(href === "/leaderboard").toBe(false);
    }
  });
});
