import { describe, expect, it } from "vitest";
import {
  hidesSiteShell,
  isActivePath,
  isNavActive,
  MOBILE_TAB_ITEMS,
  NAV_ITEMS,
  sectionLabel,
} from "@/components/shell/nav";
import { normalizeTheme, THEME_INIT_SCRIPT, THEME_STORAGE_KEY } from "@/components/shell/theme";

describe("shell navigation", () => {
  it("offers Home, Play, Cards and Decks in the sidebar", () => {
    expect(NAV_ITEMS.map((item) => item.label)).toEqual(["Home", "Play", "Cards", "Decks"]);
    expect(NAV_ITEMS.map((item) => item.href)).toEqual(["/", "/play", "/cards", "/decks"]);
  });

  it("offers five mobile tabs with Play elevated in the centre", () => {
    expect(MOBILE_TAB_ITEMS.map((item) => item.label)).toEqual([
      "Home",
      "Cards",
      "Play",
      "Decks",
      "You",
    ]);
    expect(MOBILE_TAB_ITEMS.map((item) => item.href)).toEqual([
      "/",
      "/cards",
      "/play",
      "/decks",
      "/account",
    ]);
    expect(MOBILE_TAB_ITEMS.find((item) => item.elevated)?.label).toBe("Play");
  });

  it("marks a route and its sub-routes as active", () => {
    expect(isActivePath("/cards", "/cards")).toBe(true);
    expect(isActivePath("/decks/123", "/decks")).toBe(true);
    expect(isActivePath("/decks-import", "/decks")).toBe(false);
    expect(isActivePath("/play", "/cards")).toBe(false);
    expect(isActivePath("/", "/")).toBe(true);
    expect(isActivePath("/play", "/")).toBe(false);
  });

  it("marks Play as the active nav item on the online hub", () => {
    expect(isNavActive("/online", "/play")).toBe(true);
    expect(isNavActive("/online/room/ABCD", "/play")).toBe(true);
    expect(isNavActive("/cards", "/play")).toBe(false);
    expect(isNavActive("/online", "/cards")).toBe(false);
  });

  it("keeps the global shell off focus mode, login and dev previews", () => {
    expect(hidesSiteShell("/practice")).toBe(true);
    expect(hidesSiteShell("/practice/anything")).toBe(true);
    expect(hidesSiteShell("/tutorial")).toBe(true);
    expect(hidesSiteShell("/login")).toBe(true);
    expect(hidesSiteShell("/dev/table")).toBe(true);
    expect(hidesSiteShell("/")).toBe(false);
    expect(hidesSiteShell("/", true)).toBe(false);
    expect(hidesSiteShell("/play")).toBe(false);
    expect(hidesSiteShell("/cards")).toBe(false);
    expect(hidesSiteShell("/decks/abc")).toBe(false);
  });

  it("leaves guests on the public landing without the workspace shell (#1043)", () => {
    expect(hidesSiteShell("/", false)).toBe(true);
    expect(hidesSiteShell("/play", false)).toBe(false);
    expect(hidesSiteShell("/login", false)).toBe(true);
  });

  it("keeps the global shell off online rooms and spectator watches but on the hub", () => {
    expect(hidesSiteShell("/online/room/ABCD2345")).toBe(true);
    expect(hidesSiteShell("/online/watch/ABCD2345")).toBe(true);
    expect(hidesSiteShell("/online")).toBe(false);
    expect(hidesSiteShell("/online/anything")).toBe(false);
  });

  it("labels shell routes without falling back to Workspace", () => {
    expect(sectionLabel("/")).toBe("Home");
    expect(sectionLabel("/play")).toBe("Play");
    expect(sectionLabel("/cards/abc")).toBe("Cards");
    expect(sectionLabel("/decks/abc")).toBe("Decks");
    expect(sectionLabel("/online")).toBe("Online");
    expect(sectionLabel("/unknown")).toBe("Workspace");
  });
});

describe("theme preference", () => {
  it("defaults to dark and accepts only light", () => {
    expect(normalizeTheme(null)).toBe("dark");
    expect(normalizeTheme("")).toBe("dark");
    expect(normalizeTheme("sepia")).toBe("dark");
    expect(normalizeTheme("light")).toBe("light");
    expect(normalizeTheme("dark")).toBe("dark");
  });

  it("stores the preference under one key and restores it before paint", () => {
    expect(THEME_STORAGE_KEY).toBe("riftbound.theme");
    expect(THEME_INIT_SCRIPT).toContain(JSON.stringify(THEME_STORAGE_KEY));
    expect(THEME_INIT_SCRIPT).toContain('setAttribute("data-theme"');
  });
});
