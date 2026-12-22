import { beforeEach, describe, expect, it, vi } from "vitest";
import { googleDisplayNameFromMetadata, isMissingDisplayName } from "@/lib/auth/profile-name";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  getProfile: vi.fn(),
  updateDisplayName: vi.fn(),
  markInviteJoinedOnLogin: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: () => mocks.getDb() }));
vi.mock("@/lib/db/profiles", () => ({
  getProfile: (...args: unknown[]) => mocks.getProfile(...args),
  updateDisplayName: (...args: unknown[]) => mocks.updateDisplayName(...args),
}));
vi.mock("@/lib/auth/invite-service", () => ({
  markInviteJoinedOnLogin: (...args: unknown[]) => mocks.markInviteJoinedOnLogin(...args),
}));

const { completeOAuthLogin } = await import("@/lib/auth/callback-effects");

const db = { fake: true };
const now = new Date("2026-12-22T12:00:00.000Z");

beforeEach(() => {
  mocks.getDb.mockReset();
  mocks.getDb.mockReturnValue(db);
  mocks.getProfile.mockReset();
  mocks.updateDisplayName.mockReset();
  mocks.markInviteJoinedOnLogin.mockReset();
  mocks.markInviteJoinedOnLogin.mockResolvedValue(null);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("profile name helpers (#1320)", () => {
  it("reads the Google full_name/name and ignores blanks", () => {
    expect(googleDisplayNameFromMetadata({ full_name: " Ana Silva ", name: "Other" })).toBe(
      "Ana Silva",
    );
    expect(googleDisplayNameFromMetadata({ full_name: "", name: "Ana" })).toBe("Ana");
    expect(googleDisplayNameFromMetadata({ display_name: "Only Local" })).toBeNull();
    expect(googleDisplayNameFromMetadata(null)).toBeNull();
  });

  it("treats empty or email-prefix fallback names as missing and preserves chosen names", () => {
    expect(isMissingDisplayName(null, "ana@example.com")).toBe(true);
    expect(isMissingDisplayName("   ", "ana@example.com")).toBe(true);
    expect(isMissingDisplayName("ana", "ana@example.com")).toBe(true);
    expect(isMissingDisplayName("ANA", "Ana@Example.com")).toBe(true);
    expect(isMissingDisplayName("Ana Silva", "ana@example.com")).toBe(false);
    expect(isMissingDisplayName("marco", null)).toBe(false);
  });
});

describe("completeOAuthLogin (#1320)", () => {
  const googleUser = {
    id: "u1",
    email: "friend@riftbound.gg",
    user_metadata: { full_name: "Friend Player", name: "Friend Player" },
  };

  it("fills an empty profile name from Google and marks the invite joined", async () => {
    mocks.markInviteJoinedOnLogin.mockResolvedValue({ id: "invite-1" });
    mocks.getProfile.mockResolvedValue({ id: "u1", displayName: null });
    mocks.updateDisplayName.mockResolvedValue({ id: "u1", displayName: "Friend Player" });
    await completeOAuthLogin(googleUser, now);
    expect(mocks.updateDisplayName).toHaveBeenCalledWith(db, "u1", "Friend Player");
    expect(mocks.markInviteJoinedOnLogin).toHaveBeenCalledWith(db, { userId: "u1", now });
  });

  it("replaces the trigger's email-prefix fallback but never invents a missing profile", async () => {
    mocks.markInviteJoinedOnLogin.mockResolvedValue({ id: "invite-1" });
    mocks.getProfile.mockResolvedValue({ id: "u1", displayName: "friend" });
    mocks.updateDisplayName.mockResolvedValue({ id: "u1", displayName: "Friend Player" });
    await completeOAuthLogin(googleUser, now);
    expect(mocks.updateDisplayName).toHaveBeenCalledWith(db, "u1", "Friend Player");

    mocks.getProfile.mockResolvedValue(null);
    mocks.updateDisplayName.mockReset();
    await completeOAuthLogin(googleUser, now);
    expect(mocks.updateDisplayName).not.toHaveBeenCalled();
  });

  it("never overwrites a chosen name but still joins the invite", async () => {
    mocks.markInviteJoinedOnLogin.mockResolvedValue({ id: "invite-1" });
    mocks.getProfile.mockResolvedValue({ id: "u1", displayName: "Chosen Name" });
    await completeOAuthLogin(googleUser, now);
    expect(mocks.updateDisplayName).not.toHaveBeenCalled();
    expect(mocks.markInviteJoinedOnLogin).toHaveBeenCalledWith(db, { userId: "u1", now });
  });

  it("does not change the public name when the login did not join an invite", async () => {
    mocks.getProfile.mockResolvedValue({ id: "u1", displayName: "friend" });
    await completeOAuthLogin(googleUser, now);
    expect(mocks.markInviteJoinedOnLogin).toHaveBeenCalledWith(db, { userId: "u1", now });
    expect(mocks.getProfile).not.toHaveBeenCalled();
    expect(mocks.updateDisplayName).not.toHaveBeenCalled();
  });

  it("still joins the invite when profile lookup fails and tolerates no database", async () => {
    mocks.markInviteJoinedOnLogin.mockResolvedValue({ id: "invite-1" });
    mocks.getProfile.mockRejectedValue(new Error("db down"));
    await completeOAuthLogin(googleUser, now);
    expect(mocks.updateDisplayName).not.toHaveBeenCalled();
    expect(mocks.markInviteJoinedOnLogin).toHaveBeenCalledWith(db, { userId: "u1", now });

    mocks.markInviteJoinedOnLogin.mockClear();
    mocks.getDb.mockImplementation(() => {
      throw new Error("DATABASE_URL is not set");
    });
    await expect(completeOAuthLogin(googleUser, now)).resolves.toBeUndefined();
    expect(mocks.getProfile).toHaveBeenCalledTimes(1);
    expect(mocks.markInviteJoinedOnLogin).not.toHaveBeenCalled();
  });
});
