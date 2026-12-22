import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  fetchWithTimeout: vi.fn(),
  sentinelFetch: vi.fn() as unknown as typeof fetch,
  getUserById: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => mocks.createClient(...args),
}));
vi.mock("@/lib/auth/fetch", () => ({
  fetchWithTimeout: (...args: unknown[]) => mocks.fetchWithTimeout(...args),
}));

const { createInviteAdminClient } = await import("@/lib/auth/invite-admin");
const { InviteAdminError } = await import("@/lib/auth/invite-admin-types");

const env = {
  NEXT_PUBLIC_SUPABASE_URL: "https://auth.example",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
  SUPABASE_SECRET_KEY: "sb_secret_test",
};

beforeEach(() => {
  mocks.createClient.mockReset();
  mocks.fetchWithTimeout.mockReset();
  mocks.fetchWithTimeout.mockReturnValue(mocks.sentinelFetch);
  mocks.getUserById.mockReset();
  mocks.createClient.mockReturnValue({
    auth: { admin: { getUserById: mocks.getUserById } },
  });
});

describe("invite admin client (#1320)", () => {
  it("uses the hard timeout fetch wrapper on every admin Auth call", () => {
    createInviteAdminClient(env);
    expect(mocks.fetchWithTimeout).toHaveBeenCalledWith();
    expect(mocks.createClient).toHaveBeenCalledWith(
      "https://auth.example",
      "sb_secret_test",
      expect.objectContaining({
        global: { fetch: mocks.sentinelFetch },
        auth: expect.objectContaining({
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
        }),
      }),
    );
  });

  it("returns null without the server secret key", () => {
    expect(createInviteAdminClient({ ...env, SUPABASE_SECRET_KEY: "" })).toBeNull();
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("reads last_sign_in_at from getUserById and maps Auth failures", async () => {
    const client = createInviteAdminClient(env)!;
    mocks.getUserById.mockResolvedValue({
      data: { user: { id: "u1", last_sign_in_at: "2026-12-22T12:30:00.000Z" } },
      error: null,
    });
    await expect(client.getUserById("u1")).resolves.toEqual({
      userId: "u1",
      lastSignInAt: "2026-12-22T12:30:00.000Z",
    });

    mocks.getUserById.mockResolvedValue({
      data: { user: { id: "u1", last_sign_in_at: null } },
      error: null,
    });
    await expect(client.getUserById("u1")).resolves.toEqual({
      userId: "u1",
      lastSignInAt: null,
    });

    mocks.getUserById.mockResolvedValue({
      data: { user: null },
      error: { code: "unavailable", status: 503, message: "down" },
    });
    await expect(client.getUserById("u1")).rejects.toBeInstanceOf(InviteAdminError);
  });
});
