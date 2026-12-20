import { describe, expect, it } from "vitest";
import {
  isProtectedApiPath,
  isProtectedPagePath,
  isPublicApiPath,
  isPublicPagePath,
  loginRedirectPath,
  requestPathWithQuery,
  safeLoginNext,
} from "@/lib/auth/routes";

describe("auth route policy (#1042)", () => {
  it("keeps only landing, login, auth callback, metadata and static assets public", () => {
    for (const path of [
      "/",
      "/login",
      "/auth/callback",
      "/manifest.webmanifest",
      "/sw.js",
      "/readyz",
      "/health",
      "/robots.txt",
      "/icon.svg",
      "/opengraph-image",
      "/icons/icon-192.png",
    ]) {
      expect(isPublicPagePath(path), path).toBe(true);
      expect(isProtectedPagePath(path), path).toBe(false);
    }
    for (const path of [
      "/play",
      "/practice",
      "/online",
      "/online/room/ABCD",
      "/online/watch/ABCD",
      "/decks",
      "/decks/new",
      "/decks/import",
      "/cards",
      "/cards/incinerate",
      "/cosmetics",
      "/tutorial",
      "/offline",
      "/dev/table",
      "/account",
      "/unknown",
    ]) {
      expect(isProtectedPagePath(path), path).toBe(true);
    }
  });

  it("protects every API except assets, health and auth callbacks", () => {
    expect(isPublicApiPath("/api/offline/assets")).toBe(true);
    expect(isPublicApiPath("/api/health")).toBe(true);
    expect(isPublicApiPath("/api/auth/session")).toBe(true);
    for (const path of [
      "/api/cards",
      "/api/cards/details",
      "/api/decks/catalog",
      "/api/offline/catalog",
      "/api/offline/pack",
      "/api/other",
    ]) {
      expect(isProtectedApiPath(path), path).toBe(true);
      expect(isPublicApiPath(path), path).toBe(false);
    }
  });

  it("preserves the original path and query in the login redirect", () => {
    expect(loginRedirectPath(requestPathWithQuery("/practice", "?seed=7&vs=bot"))).toBe(
      `/login?next=${encodeURIComponent("/practice?seed=7&vs=bot")}`,
    );
    expect(loginRedirectPath("/online/room/ABCD2345")).toBe(
      `/login?next=${encodeURIComponent("/online/room/ABCD2345")}`,
    );
    expect(loginRedirectPath("/login")).toBe("/login");
  });

  it("never redirects a signed-in login visit back into a loop or external URL", () => {
    expect(safeLoginNext("/decks?tab=mine")).toBe("/decks?tab=mine");
    for (const hostile of [
      undefined,
      "",
      "https://evil.example",
      "//evil.example",
      "/login",
      "/login?next=/decks",
      "/auth/callback",
      "/\\evil",
      "/decks\r\nSet-Cookie: x=1",
    ]) {
      expect(safeLoginNext(hostile, "/"), String(hostile)).toBe("/");
    }
  });
});
