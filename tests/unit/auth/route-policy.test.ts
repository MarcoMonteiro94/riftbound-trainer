import { describe, expect, it } from "vitest";
import {
  isBetaGatedApiPath,
  isBetaGatedPagePath,
  isFileLikePath,
  isProtectedApiPath,
  isProtectedPagePath,
  isPublicApiPath,
  isPublicPagePath,
  isPublicPath,
  loginRedirectPath,
  requestPathWithQuery,
  safeLoginNext,
} from "@/lib/auth/routes";

const PUBLIC_PATHS = [
  "/login",
  "/auth/callback",
  "/readyz",
  "/version",
  "/sw.js",
  "/manifest.webmanifest",
  "/robots.txt",
  "/favicon.ico",
  "/icon.svg",
  "/apple-icon",
  "/icons/icon-192.png",
  "/icons/apple-touch-icon.png",
] as const;

const PROTECTED_PATHS = [
  "/",
  "/play",
  "/practice",
  "/online",
  "/online/room/ABCD",
  "/online/watch/ABCD",
  "/decks",
  "/decks/new",
  "/decks/import",
  "/decks/a.png",
  "/cards",
  "/cards/incinerate",
  "/cards/x.png",
  "/you/matches/x.png",
  "/cosmetics",
  "/cosmetics/playmats/playmat-fury.svg",
  "/audio/theme.ogg",
  "/tutorial",
  "/offline",
  "/dev/table",
  "/account",
  "/unknown",
  "/opengraph-image",
  "/twitter-image",
  "/sitemap.xml",
  "/health",
  "/api/health",
  "/api/offline/assets",
  "/api/auth/session",
  "/auth/other",
  "/auth/settings",
  "/login/",
  "/LOGIN",
  "//login",
  "/decks/%2e%2e/login",
] as const;

describe("auth route policy (#1042/#1307)", () => {
  it("allows only the minimal public list without a session", () => {
    for (const path of PUBLIC_PATHS) {
      expect(isPublicPath(path), path).toBe(true);
      expect(isPublicPagePath(path), path).toBe(true);
      expect(isProtectedPagePath(path), path).toBe(false);
    }
    for (const hostileIcon of [
      "/icons/",
      "/icons/../decks",
      "/icons/%2e%2e/decks",
      "/icons/..%2fdecks",
      "/icons//icon-192.png",
      "/icons/nested/icon.png",
      "/ICONS/icon-192.png",
    ]) {
      expect(isPublicPath(hostileIcon), hostileIcon).toBe(false);
      expect(isProtectedPagePath(hostileIcon), hostileIcon).toBe(true);
    }
  });

  it("denies by default: everything outside the list is protected", () => {
    for (const path of PROTECTED_PATHS) {
      expect(isPublicPath(path), path).toBe(false);
      expect(isProtectedPagePath(path), path).toBe(true);
    }
    expect(isPublicApiPath("/api/offline/assets")).toBe(false);
    expect(isPublicApiPath("/api/auth/session")).toBe(false);
  });

  it("protects every API; there is no public API allowlist anymore (#1307)", () => {
    for (const path of [
      "/api",
      "/api/cards",
      "/api/cards/details",
      "/api/decks/catalog",
      "/api/offline/catalog",
      "/api/offline/pack",
      "/api/offline/assets",
      "/api/feedback",
      "/api/other",
    ]) {
      expect(isProtectedApiPath(path), path).toBe(true);
      expect(isPublicApiPath(path), path).toBe(false);
    }
  });

  it("treats files, assets under /audio and /cosmetics and extension paths as 401 resources", () => {
    for (const path of [
      "/api/cards",
      "/audio/theme.ogg",
      "/audio/other.mp3",
      "/AUDIO/theme.ogg",
      "/cosmetics/playmats/playmat-fury.svg",
      "/cosmetics/cardbacks/cardback-body.svg",
      "/COSMETICS/playmats/playmat-fury.svg",
      "/decks/a.png",
      "/cards/x.png",
      "/online/room/X.png",
      "/you/matches/x.png",
      "/decks/a.jpg",
      "/online/room/X.mp3",
      "/LOGIN.PNG",
      "/favicon.ico",
      "/icons/icon-192.png",
      "/sw.js",
      "/_next/data/build/page.json",
    ]) {
      expect(isFileLikePath(path), path).toBe(true);
    }
    for (const path of [
      "/decks",
      "/play",
      "/login",
      "/login/",
      "/cards/incinerate",
      "/cosmetics",
      "/cosmetics/",
    ]) {
      expect(isFileLikePath(path), path).toBe(false);
    }
  });

  it("classifies the beta-gated pages and APIs (#1209)", () => {
    for (const path of ["/stats", "/leaderboard", "/you", "/you/matches/abc"]) {
      expect(isBetaGatedPagePath(path), path).toBe(true);
    }
    for (const path of ["/", "/play", "/online", "/cards", "/decks", "/stats-extra", "/your"]) {
      expect(isBetaGatedPagePath(path), path).toBe(false);
    }
    for (const path of [
      "/api/leaderboard",
      "/api/stats/global",
      "/api/me/stats",
      "/api/me/matches",
      "/api/me/matches/abc",
    ]) {
      expect(isBetaGatedApiPath(path), path).toBe(true);
    }
    for (const path of ["/api/cards", "/api/decks/catalog", "/api/me-other", "/api/statsx"]) {
      expect(isBetaGatedApiPath(path), path).toBe(false);
    }
  });

  it("sends / to the plain login and preserves other protected paths in next", () => {
    expect(loginRedirectPath("/")).toBe("/login");
    expect(loginRedirectPath("/login")).toBe("/login");
    expect(loginRedirectPath("/login/")).toBe("/login");
    expect(loginRedirectPath("/auth/callback")).toBe("/login");
    expect(loginRedirectPath(requestPathWithQuery("/practice", "?seed=7&vs=bot"))).toBe(
      `/login?next=${encodeURIComponent("/practice?seed=7&vs=bot")}`,
    );
    expect(loginRedirectPath("/online/room/ABCD2345")).toBe(
      `/login?next=${encodeURIComponent("/online/room/ABCD2345")}`,
    );
    expect(loginRedirectPath("//evil.example")).toBe("/login");
  });

  it("never redirects a signed-in login visit back into a loop or external URL", () => {
    expect(safeLoginNext("/decks?tab=mine")).toBe("/decks?tab=mine");
    for (const hostile of [
      undefined,
      "",
      "https://evil.example",
      "//evil.example",
      "/login",
      "/login/",
      "/login?next=/decks",
      "/auth/callback",
      "/\\evil",
      "/decks\r\nSet-Cookie: x=1",
    ]) {
      expect(safeLoginNext(hostile, "/"), String(hostile)).toBe("/");
    }
  });
});
