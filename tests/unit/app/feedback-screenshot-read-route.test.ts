import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  getDb: vi.fn(),
  getFeedbackById: vi.fn(),
  createClient: vi.fn(),
  download: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  getSessionUser: mocks.getSessionUser,
  createServerSupabase: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ getDb: mocks.getDb }));
vi.mock("@/lib/db/feedback", () => ({ getFeedbackById: mocks.getFeedbackById }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

const { GET } = await import("@/app/api/feedback/[id]/screenshot/route");

const OWNER = { id: "11111111-1111-4111-8111-111111111111", email: "owner@riftbound.gg" };
const OTHER = { id: "22222222-2222-4222-8222-222222222222", email: "other@riftbound.gg" };
const ADMIN = { id: "33333333-3333-4333-8333-333333333333", email: "admin@riftbound.gg" };
const ID = "44444444-4444-4444-8444-444444444444";
const PATH = `${OWNER.id}/123.jpg`;
const BYTES = Uint8Array.from([0xff, 0xd8, 0xff]);

const call = (id = ID) =>
  GET(new Request(`http://localhost/api/feedback/${id}/screenshot`), {
    params: Promise.resolve({ id }),
  });

beforeEach(() => {
  Object.values(mocks).forEach((fn) => fn.mockReset());
  vi.stubEnv("ADMIN_EMAILS", ADMIN.email);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
  mocks.getSessionUser.mockResolvedValue(OWNER);
  mocks.getFeedbackById.mockResolvedValue({ id: ID, userId: OWNER.id, screenshotUrl: PATH });
  mocks.download.mockResolvedValue({ data: new Blob([BYTES]), error: null });
  mocks.createClient.mockReturnValue({ storage: { from: () => ({ download: mocks.download }) } });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/feedback/[id]/screenshot (#1465)", () => {
  it.each([
    ["owner", OWNER],
    ["admin", ADMIN],
  ])("serves the image to the %s with private headers", async (_name, user) => {
    mocks.getSessionUser.mockResolvedValue(user);
    const response = await call();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(BYTES);
    expect(mocks.download).toHaveBeenCalledWith(PATH);
    expect(mocks.createClient.mock.calls[0]?.[1]).toBe("sb_secret_test");
  });

  it("answers another account like the detail does, without touching Storage", async () => {
    mocks.getSessionUser.mockResolvedValue(OTHER);
    const response = await call();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found", message: "Feedback not found." });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("requires a session", async () => {
    mocks.getSessionUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    expect(mocks.getFeedbackById).not.toHaveBeenCalled();
  });

  it.each([
    ["no screenshot", null],
    ["a legacy external URL", "https://example.test/shot.png"],
    ["someone else's folder", `${OTHER.id}/123.png`],
    ["a traversal", `${OWNER.id}/../${OTHER.id}/123.png`],
  ])("returns 404 for %s", async (_name, screenshotUrl) => {
    mocks.getFeedbackById.mockResolvedValue({ id: ID, userId: OWNER.id, screenshotUrl });
    expect((await call()).status).toBe(404);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("returns 404 for an unknown or malformed id", async () => {
    mocks.getFeedbackById.mockResolvedValue(null);
    expect((await call()).status).toBe(404);
    expect((await call("nope")).status).toBe(404);
  });

  it("returns 503 without SUPABASE_SECRET_KEY", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    const response = await call();
    expect(response.status).toBe(503);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("maps a missing object to 404 and other Storage failures to 503", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.download.mockResolvedValueOnce({
      data: null,
      error: { name: "StorageApiError", status: 404 },
    });
    expect((await call()).status).toBe(404);
    mocks.download.mockResolvedValueOnce({
      data: null,
      error: { name: "StorageUnknownError" },
    });
    expect((await call()).status).toBe(503);
    mocks.download.mockRejectedValueOnce(new Error("boom"));
    expect((await call()).status).toBe(503);
  });
});
