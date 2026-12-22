import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  configured: true,
  getUser: vi.fn(),
  createServerClient: vi.fn(),
}));

vi.mock("@/lib/auth/config", () => ({
  readSupabasePublicConfig: () =>
    mocks.configured ? { url: "http://auth.local", anonKey: "anon" } : null,
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: (...args: unknown[]) => mocks.createServerClient(...args),
}));

const { proxy } = await import("@/proxy");

function request(path: string, init: { session?: boolean; sessionOnly?: boolean } = {}) {
  const headers = new Headers();
  if (init.session !== false) headers.set("cookie", "sb-localhost-auth-token=session");
  if (init.sessionOnly) headers.set("cookie", "sb-localhost-auth-token=session; rb-session-only=1");
  return new NextRequest(`http://localhost:3100${path}`, { headers });
}

beforeEach(() => {
  mocks.configured = true;
  mocks.getUser.mockReset();
  mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
  mocks.createServerClient.mockReset();
  mocks.createServerClient.mockImplementation(() => ({
    auth: { getUser: mocks.getUser },
  }));
});

describe("proxy auth gating (#1042)", () => {
  it("redirects a guest from protected pages to login preserving the query string", async () => {
    const response = await proxy(request("/practice?seed=1&vs=hotseat"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      `http://localhost:3100/login?next=${encodeURIComponent("/practice?seed=1&vs=hotseat")}`,
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("redirects /cosmetics to the existing home before auth while the flag is off (#1280)", async () => {
    for (const path of ["/cosmetics", "/cosmetics?picker=playmat", "/cosmetics?picker=cardback"]) {
      const response = await proxy(request(path));
      expect(response.status, path).toBe(307);
      expect(response.headers.get("location"), path).toBe("http://localhost:3100/");
      expect(response.headers.get("cache-control"), path).toBe("no-store");
    }
    const guest = await proxy(request("/cosmetics", { session: false }));
    expect(guest.headers.get("location")).toBe("http://localhost:3100/");
    expect(mocks.createServerClient).not.toHaveBeenCalled();
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it("works with no cookie or an invalid session cookie", async () => {
    const noCookie = await proxy(request("/online", { session: false }));
    expect(noCookie.headers.get("location")).toBe(
      `http://localhost:3100/login?next=${encodeURIComponent("/online")}`,
    );
    mocks.getUser.mockRejectedValue(new Error("offline"));
    const invalid = await proxy(request("/decks"));
    expect(invalid.headers.get("location")).toBe(
      `http://localhost:3100/login?next=${encodeURIComponent("/decks")}`,
    );
  });

  it("returns 401 JSON from protected APIs without a session and leaves public APIs open", async () => {
    for (const path of [
      "/api/cards",
      "/api/cards/details",
      "/api/decks/catalog",
      "/api/offline/catalog",
      "/api/offline/pack",
    ]) {
      const response = await proxy(request(path));
      expect(response.status, path).toBe(401);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toMatchObject({ error: "unauthorized" });
    }
    const assets = await proxy(request("/api/offline/assets"));
    expect(assets.status).toBe(200);
  });

  it("keeps the landing, login and auth callback public for guests", async () => {
    for (const path of ["/", "/login", "/auth/callback", "/manifest.webmanifest"]) {
      const response = await proxy(request(path));
      expect(response.headers.get("location"), path).toBeNull();
      expect(response.status, path).toBe(200);
    }
  });

  it("lets a validated session through to protected pages and APIs", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    const page = await proxy(request("/decks"));
    expect(page.headers.get("location")).toBeNull();
    const api = await proxy(request("/api/cards"));
    expect(api.status).toBe(200);
  });

  it("returns 403 beta_required from beta APIs for new accounts and lets beta accounts through (#1209)", async () => {
    const previousCutoff = process.env.BETA_ACCESS_CUTOFF;
    const previousAllowlist = process.env.BETA_ALLOWLIST_EMAILS;
    process.env.BETA_ACCESS_CUTOFF = "2026-12-01T00:00:00.000Z";
    process.env.BETA_ALLOWLIST_EMAILS = "beta@riftbound.gg";
    try {
      for (const path of [
        "/api/leaderboard",
        "/api/stats/global",
        "/api/me/stats",
        "/api/me/matches",
      ]) {
        mocks.getUser.mockResolvedValue({
          data: {
            user: { id: "u-new", email: "new@riftbound.gg", created_at: "2026-12-15T00:00:00Z" },
          },
          error: null,
        });
        const blocked = await proxy(request(path));
        expect(blocked.status, path).toBe(403);
        expect(blocked.headers.get("cache-control")).toBe("no-store");
        expect(await blocked.json()).toEqual({
          error: "beta_required",
          message: "This feature is coming soon.",
        });
      }
      mocks.getUser.mockResolvedValue({
        data: {
          user: { id: "u-old", email: "old@riftbound.gg", created_at: "2026-06-01T00:00:00Z" },
        },
        error: null,
      });
      const oldAccount = await proxy(request("/api/leaderboard"));
      expect(oldAccount.status).toBe(200);
      mocks.getUser.mockResolvedValue({
        data: {
          user: { id: "u-allow", email: "Beta@riftbound.gg", created_at: "2026-12-15T00:00:00Z" },
        },
        error: null,
      });
      const allowlisted = await proxy(request("/api/me/stats"));
      expect(allowlisted.status).toBe(200);
    } finally {
      if (previousCutoff === undefined) delete process.env.BETA_ACCESS_CUTOFF;
      else process.env.BETA_ACCESS_CUTOFF = previousCutoff;
      if (previousAllowlist === undefined) delete process.env.BETA_ALLOWLIST_EMAILS;
      else process.env.BETA_ALLOWLIST_EMAILS = previousAllowlist;
    }
  });

  it("sends a signed-in visitor from /login to the safe next path or home", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    const withNext = await proxy(request("/login?next=%2Fdecks%3Ftab%3Dmine"));
    expect(withNext.headers.get("location")).toBe("http://localhost:3100/decks?tab=mine");
    const hostile = await proxy(request("/login?next=https%3A%2F%2Fevil.example"));
    expect(hostile.headers.get("location")).toBe("http://localhost:3100/");
    const account = await proxy(request("/account"));
    expect(account.headers.get("location")).toBeNull();
  });

  it("preserves session-cookie policy when refreshing tokens for a session-only login", async () => {
    const refreshed = [
      { name: "sb-localhost-auth-token", value: "fresh", options: { maxAge: 34560000, path: "/" } },
      { name: "sb-old-auth-token", value: "", options: { maxAge: 0, path: "/" } },
    ];
    const run = async (sessionOnly: boolean) => {
      mocks.createServerClient.mockImplementationOnce((_url, _key, options) => ({
        auth: {
          getUser: async () => {
            options.cookies.setAll(refreshed);
            return { data: { user: { id: "u1" } }, error: null };
          },
        },
      }));
      return proxy(request("/decks", { sessionOnly }));
    };

    const temporary = await run(true);
    const temporaryCookies = temporary.headers.getSetCookie();
    const fresh = temporaryCookies.find((cookie) => cookie.startsWith("sb-localhost-auth-token="));
    expect(fresh).toBeDefined();
    expect(fresh).not.toMatch(/Max-Age=/i);
    expect(fresh).not.toMatch(/Expires=/i);
    expect(temporaryCookies.some((cookie) => /sb-old-auth-token=;.*Max-Age=0/i.test(cookie))).toBe(
      true,
    );

    const persistent = await run(false);
    const persistentFresh = persistent.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith("sb-localhost-auth-token="));
    expect(persistentFresh).toMatch(/Max-Age=34560000/i);
  });
});
