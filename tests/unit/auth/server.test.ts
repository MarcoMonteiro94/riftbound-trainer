import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookieStore: {
    getAll: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
  },
  createServerClient: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => mocks.cookieStore }));
vi.mock("@/lib/auth/config", () => ({
  readSupabasePublicConfig: () => ({ url: "http://auth.local", anonKey: "anon" }),
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: (...args: unknown[]) => mocks.createServerClient(...args),
}));

const { clearSupabaseAuthCookies, createServerSupabase, getSessionUser, markSessionPersistence } =
  await import("@/lib/auth/server");

function clientOptions() {
  const options = mocks.createServerClient.mock.calls.at(-1)?.[2] as {
    cookies: {
      setAll: (
        cookies: {
          name: string;
          value: string;
          options: Record<string, unknown>;
        }[],
      ) => void;
    };
  };
  return options;
}

beforeEach(() => {
  mocks.cookieStore.getAll.mockReset();
  mocks.cookieStore.getAll.mockReturnValue([]);
  mocks.cookieStore.set.mockReset();
  mocks.cookieStore.delete.mockReset();
  mocks.createServerClient.mockReset();
  mocks.createServerClient.mockReturnValue({ auth: {} });
});

describe("server Supabase cookies (#1128)", () => {
  it("writes persistent cookies by default and preserves deletions", async () => {
    await createServerSupabase();
    const options = clientOptions();
    const expires = new Date("2028-01-25T00:00:00Z");
    options.cookies.setAll([
      { name: "sb-auth-token", value: "v", options: { maxAge: 34560000, expires, path: "/" } },
      { name: "sb-old", value: "", options: { maxAge: 0, path: "/" } },
    ]);
    expect(mocks.cookieStore.set).toHaveBeenNthCalledWith(1, "sb-auth-token", "v", {
      maxAge: 34560000,
      expires,
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: false,
    });
    expect(mocks.cookieStore.set).toHaveBeenNthCalledWith(2, "sb-old", "", {
      maxAge: 0,
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: false,
    });
  });

  it("drops maxAge and expires for session cookies when persistence is off", async () => {
    await createServerSupabase({ persistent: false });
    const options = clientOptions();
    options.cookies.setAll([
      {
        name: "sb-auth-token",
        value: "v",
        options: { maxAge: 34560000, expires: new Date("2028-01-25T00:00:00Z"), path: "/" },
      },
      { name: "sb-old", value: "", options: { maxAge: 0, path: "/" } },
    ]);
    expect(mocks.cookieStore.set).toHaveBeenNthCalledWith(1, "sb-auth-token", "v", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: false,
    });
    expect(mocks.cookieStore.set).toHaveBeenNthCalledWith(2, "sb-old", "", {
      maxAge: 0,
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: false,
    });
  });

  it("marks and clears the session-only hint without a maxAge", async () => {
    await markSessionPersistence(false);
    expect(mocks.cookieStore.set).toHaveBeenCalledWith("rb-session-only", "1", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: false,
    });

    await markSessionPersistence(true);
    expect(mocks.cookieStore.delete).toHaveBeenCalledWith("rb-session-only");
  });

  it("clears Supabase auth cookies and the session-only hint on sign out", async () => {
    mocks.cookieStore.getAll.mockReturnValue([
      { name: "sb-auth-token.0", value: "a" },
      { name: "sb-refresh", value: "r" },
    ]);
    await clearSupabaseAuthCookies();
    expect(mocks.cookieStore.delete).toHaveBeenCalledWith("sb-auth-token.0");
    expect(mocks.cookieStore.delete).toHaveBeenCalledWith("rb-session-only");
  });
});

describe("getSessionUser (#1209)", () => {
  it("reads the validated email and created_at for the beta gate", async () => {
    mocks.createServerClient.mockReturnValue({
      auth: {
        getUser: async () => ({
          data: {
            user: {
              id: "u1",
              email: "player@riftbound.gg",
              created_at: "2026-06-01T00:00:00.000Z",
              user_metadata: { display_name: "Player One" },
            },
          },
          error: null,
        }),
      },
    });
    await expect(getSessionUser()).resolves.toEqual({
      id: "u1",
      email: "player@riftbound.gg",
      displayName: "Player One",
      createdAt: "2026-06-01T00:00:00.000Z",
    });
  });

  it("returns null when GoTrue has no session or fails", async () => {
    mocks.createServerClient.mockReturnValue({
      auth: { getUser: async () => ({ data: { user: null }, error: null }) },
    });
    await expect(getSessionUser()).resolves.toBeNull();
    mocks.createServerClient.mockReturnValue({
      auth: {
        getUser: async () => {
          throw new Error("offline");
        },
      },
    });
    await expect(getSessionUser()).resolves.toBeNull();
  });
});
