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
