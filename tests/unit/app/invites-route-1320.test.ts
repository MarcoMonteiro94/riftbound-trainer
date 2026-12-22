import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireApiUser: vi.fn(),
  invitesConfigured: vi.fn(),
  createInviteAdminClient: vi.fn(),
  listInvitesForAdmin: vi.fn(),
  createInviteForAdmin: vi.fn(),
  cancelInviteForAdmin: vi.fn(),
  getDb: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/guard", () => ({
  requireApiUser: () => mocks.requireApiUser(),
}));
vi.mock("@/lib/auth/invite-admin", () => ({
  invitesConfigured: () => mocks.invitesConfigured(),
  createInviteAdminClient: () => mocks.createInviteAdminClient(),
}));
vi.mock("@/lib/auth/invite-service", () => ({
  listInvitesForAdmin: (...args: unknown[]) => mocks.listInvitesForAdmin(...args),
  createInviteForAdmin: (...args: unknown[]) => mocks.createInviteForAdmin(...args),
  cancelInviteForAdmin: (...args: unknown[]) => mocks.cancelInviteForAdmin(...args),
}));
vi.mock("@/lib/db", () => ({ getDb: () => mocks.getDb() }));
vi.mock("@/lib/db/read", () => ({
  readWithDeadline: (fn: () => Promise<unknown>) => fn(),
}));

const invitesRoute = await import("@/app/api/invites/route");
const inviteIdRoute = await import("@/app/api/invites/[id]/route");

const db = { fake: true };
const admin = { fakeAdmin: true };
const now = new Date("2026-12-22T12:00:00.000Z");
const record = {
  id: "11111111-1111-4111-8111-111111111111",
  tokenHash: "a".repeat(64),
  label: "Ana",
  email: null,
  userId: null,
  createdBy: "admin-id",
  expiresAt: new Date("2026-12-29T12:00:00.000Z"),
  joinedAt: null,
  canceledAt: null,
  createdAt: new Date("2026-12-22T12:00:00.000Z"),
  updatedAt: new Date("2026-12-22T12:00:00.000Z"),
};
const payload = {
  id: record.id,
  label: "Ana",
  status: "waiting",
  expiresAt: record.expiresAt.toISOString(),
  createdAt: record.createdAt.toISOString(),
};

function asUser(email: string | null) {
  mocks.requireApiUser.mockResolvedValue({
    user: { id: email === "admin@riftbound.gg" ? "admin-id" : "user-id", email },
    response: null,
  });
}

function jsonRequest(url: string, method: string, body?: unknown): Request {
  return new Request(`http://localhost:3100${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

beforeEach(() => {
  vi.stubEnv("ADMIN_EMAILS", "admin@riftbound.gg");
  vi.useFakeTimers();
  vi.setSystemTime(now);
  mocks.requireApiUser.mockReset();
  mocks.invitesConfigured.mockReset();
  mocks.invitesConfigured.mockReturnValue(true);
  mocks.createInviteAdminClient.mockReset();
  mocks.createInviteAdminClient.mockReturnValue(admin);
  mocks.listInvitesForAdmin.mockReset();
  mocks.listInvitesForAdmin.mockResolvedValue([record]);
  mocks.createInviteForAdmin.mockReset();
  mocks.createInviteForAdmin.mockResolvedValue({ invite: record, token: "T".repeat(43) });
  mocks.cancelInviteForAdmin.mockReset();
  mocks.getDb.mockReset();
  mocks.getDb.mockReturnValue(db);
  asUser("admin@riftbound.gg");
});

describe("/api/invites admin auth and secret (#1320)", () => {
  it("passes through 401 without a session and 403 for non-admin on every method", async () => {
    const unauthorized = Response.json({ error: "unauthorized" }, { status: 401 });
    mocks.requireApiUser.mockResolvedValue({ user: null, response: unauthorized });
    for (const response of [
      await invitesRoute.GET(),
      await invitesRoute.POST(jsonRequest("/api/invites", "POST", {})),
      await inviteIdRoute.DELETE(jsonRequest(`/api/invites/${record.id}`, "DELETE"), {
        params: Promise.resolve({ id: record.id }),
      }),
    ]) {
      expect(response.status).toBe(401);
    }
    expect(mocks.listInvitesForAdmin).not.toHaveBeenCalled();

    asUser("player@riftbound.gg");
    for (const response of [
      await invitesRoute.GET(),
      await invitesRoute.POST(jsonRequest("/api/invites", "POST", { label: "Ana" })),
      await inviteIdRoute.DELETE(jsonRequest(`/api/invites/${record.id}`, "DELETE"), {
        params: Promise.resolve({ id: record.id }),
      }),
    ]) {
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: "forbidden" });
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(mocks.createInviteForAdmin).not.toHaveBeenCalled();
    expect(mocks.cancelInviteForAdmin).not.toHaveBeenCalled();
  });

  it("answers 503 with the clear message when SUPABASE_SECRET_KEY is missing", async () => {
    mocks.invitesConfigured.mockReturnValue(false);
    for (const response of [
      await invitesRoute.GET(),
      await invitesRoute.POST(jsonRequest("/api/invites", "POST", { label: "Ana" })),
      await inviteIdRoute.DELETE(jsonRequest(`/api/invites/${record.id}`, "DELETE"), {
        params: Promise.resolve({ id: record.id }),
      }),
    ]) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        error: "not_configured",
        message: "Invites aren't set up yet.",
      });
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });
});

describe("/api/invites create/list/cancel (#1320)", () => {
  it("lists invites as admin without hashes or emails", async () => {
    const response = await invitesRoute.GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ invites: [payload] });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("creates a link once and returns only its path plus the invite payload", async () => {
    const response = await invitesRoute.POST(
      jsonRequest("/api/invites", "POST", { label: "  Ana  " }),
    );
    expect(response.status).toBe(201);
    const body = (await response.json()) as { invite: unknown; path: string; token?: string };
    expect(body).toEqual({ invite: payload, path: `/invite/${"T".repeat(43)}` });
    expect(body.token).toBeUndefined();
    expect(mocks.createInviteForAdmin).toHaveBeenCalledWith(db, {
      createdBy: "admin-id",
      label: "Ana",
      now,
    });
  });

  it("rejects malformed bodies and labels before touching the database", async () => {
    const badJson = new Request("http://localhost:3100/api/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    });
    expect((await invitesRoute.POST(badJson)).status).toBe(400);
    expect((await invitesRoute.POST(jsonRequest("/api/invites", "POST", []))).status).toBe(400);
    const tooLong = await invitesRoute.POST(
      jsonRequest("/api/invites", "POST", { label: "a".repeat(81) }),
    );
    expect(tooLong.status).toBe(400);
    expect(await tooLong.json()).toMatchObject({
      error: "invalid_request",
      message: "Enter a name with 80 characters or fewer.",
    });
    expect(mocks.createInviteForAdmin).not.toHaveBeenCalled();
  });

  it("cancels waiting invites and maps not found, not waiting and unavailable", async () => {
    const canceled = { ...record, canceledAt: now };
    mocks.cancelInviteForAdmin.mockResolvedValue({ status: "ok", invite: canceled });
    const ok = await inviteIdRoute.DELETE(jsonRequest(`/api/invites/${record.id}`, "DELETE"), {
      params: Promise.resolve({ id: record.id }),
    });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      invite: { ...payload, status: "canceled" },
    });
    expect(mocks.cancelInviteForAdmin).toHaveBeenCalledWith(db, admin, {
      id: record.id,
      now,
    });

    mocks.cancelInviteForAdmin.mockResolvedValue({ status: "not_found" });
    expect(
      (
        await inviteIdRoute.DELETE(jsonRequest(`/api/invites/${record.id}`, "DELETE"), {
          params: Promise.resolve({ id: record.id }),
        })
      ).status,
    ).toBe(404);

    mocks.cancelInviteForAdmin.mockResolvedValue({ status: "not_waiting" });
    const conflict = await inviteIdRoute.DELETE(
      jsonRequest(`/api/invites/${record.id}`, "DELETE"),
      { params: Promise.resolve({ id: record.id }) },
    );
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: "not_waiting" });

    mocks.cancelInviteForAdmin.mockResolvedValue({ status: "unavailable" });
    const unavailable = await inviteIdRoute.DELETE(
      jsonRequest(`/api/invites/${record.id}`, "DELETE"),
      { params: Promise.resolve({ id: record.id }) },
    );
    expect(unavailable.status).toBe(503);

    const badId = await inviteIdRoute.DELETE(jsonRequest("/api/invites/nope", "DELETE"), {
      params: Promise.resolve({ id: "nope" }),
    });
    expect(badId.status).toBe(404);
  });
});
