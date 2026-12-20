import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const getSessionUser = vi.fn();
vi.mock("@/lib/auth/server", () => ({ getSessionUser: () => getSessionUser() }));
const getProfileRow = vi.fn();
vi.mock("@/lib/db/profiles", () => ({
  getProfile: (...args: unknown[]) => getProfileRow(...args),
}));
const getDb = vi.fn();
vi.mock("@/lib/db", () => ({ getDb: () => getDb() }));

const { getProfile, getViewer, isPremium } = await import("@/lib/auth/profile");

const user = { id: "u1", email: "marco@riftbound.gg", displayName: "Marco" };
const profile = (premium: boolean) => ({
  id: "u1",
  displayName: "Marco",
  premium,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-02T00:00:00Z"),
});

beforeEach(() => {
  getSessionUser.mockReset();
  getProfileRow.mockReset();
  getDb.mockReset();
  getDb.mockReturnValue({});
});

describe("profile helpers", () => {
  it("returns null and not premium for guests without querying the database", async () => {
    getSessionUser.mockResolvedValue(null);
    await expect(getProfile()).resolves.toBeNull();
    await expect(isPremium()).resolves.toBe(false);
    await expect(getViewer()).resolves.toBeNull();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("reads the signed-in user profile and premium flag", async () => {
    getSessionUser.mockResolvedValue(user);
    getProfileRow.mockResolvedValue(profile(true));
    await expect(getProfile()).resolves.toMatchObject({ id: "u1", premium: true });
    await expect(isPremium()).resolves.toBe(true);
    await expect(getViewer()).resolves.toMatchObject({ user, premium: true });
    expect(getProfileRow).toHaveBeenCalledWith({}, "u1");
  });

  it("treats a free account as not premium and tolerates a missing profile", async () => {
    getSessionUser.mockResolvedValue(user);
    getProfileRow.mockResolvedValue(profile(false));
    await expect(isPremium()).resolves.toBe(false);
    getProfileRow.mockResolvedValue(null);
    await expect(getProfile()).resolves.toBeNull();
    await expect(getViewer()).resolves.toMatchObject({ user, profile: null, premium: false });
  });

  it("fails closed to not premium when the database is unavailable", async () => {
    getSessionUser.mockResolvedValue(user);
    getProfileRow.mockRejectedValue(new Error("no db"));
    getDb.mockImplementation(() => {
      throw new Error("DATABASE_URL is not set");
    });
    await expect(getProfile()).resolves.toBeNull();
    await expect(isPremium()).resolves.toBe(false);
  });
});
