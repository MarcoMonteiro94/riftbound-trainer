import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  INVITE_TTL_DAYS,
  inviteExpiresAt,
  invitePath,
  inviteStatus,
  inviteTokenFromPath,
  isInviteAcceptable,
  isInvitePath,
  isInviteToken,
  normalizeInviteEmail,
  parseInviteLabel,
  toInviteListItem,
} from "@/lib/auth/invites";
import { generateInviteToken, hashInviteToken } from "@/lib/auth/invite-crypto";
import {
  INVITE_ATTEMPTS_PER_INVITE,
  SlidingWindowRateLimiter,
  createInviteLimiters,
} from "@/lib/auth/invite-rate-limit";

vi.mock("server-only", () => ({}));

const { invitesConfigured, readSupabaseSecretKey } = await import("@/lib/auth/invite-admin");

const NOW = new Date("2026-12-22T12:00:00.000Z");

describe("invite token and hash (#1320)", () => {
  it("generates 32 random bytes as a 43-char base64url token and stores only SHA-256", () => {
    const token = generateInviteToken();
    expect(token).toHaveLength(43);
    expect(isInviteToken(token)).toBe(true);
    expect(generateInviteToken()).not.toBe(token);

    const hash = hashInviteToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(createHash("sha256").update(token, "utf8").digest("hex"));
    expect(hash).not.toContain(token);
    expect(hashInviteToken(token)).toBe(hash);
  });

  it("rejects malformed tokens before hashing", () => {
    for (const value of [
      "",
      "short",
      "A".repeat(42),
      "A".repeat(44),
      `${"A".repeat(42)}=`,
      "A".repeat(42) + "!",
    ]) {
      expect(isInviteToken(value), value).toBe(false);
      expect(() => hashInviteToken(value), value).toThrow();
    }
    expect(isInviteToken("A".repeat(43))).toBe(true);
  });

  it("accepts only the exact /invite/<token> path as public", () => {
    const token = generateInviteToken();
    expect(inviteTokenFromPath(`/invite/${token}`)).toBe(token);
    expect(invitePath(token)).toBe(`/invite/${token}`);
    expect(isInvitePath(`/invite/${token}`)).toBe(true);
    for (const path of [
      "/invite",
      "/invite/",
      `/invite/${token}/`,
      `/invite/${token}/x`,
      `/invite/${token}x`,
      "/invite/short",
      "/INVITE/" + token,
    ]) {
      expect(isInvitePath(path), path).toBe(false);
    }
  });
});

describe("invite expiry and status (#1320)", () => {
  it("expires exactly 7 days after creation", () => {
    const expires = inviteExpiresAt(NOW);
    expect(expires.toISOString()).toBe("2026-12-29T12:00:00.000Z");
    expect(INVITE_TTL_DAYS).toBe(7);
  });

  it("derives waiting/joined/expired/canceled with deterministic precedence", () => {
    const base = {
      expiresAt: new Date(NOW.getTime() + 1000),
      joinedAt: null,
      canceledAt: null,
    };
    expect(inviteStatus(base, NOW)).toBe("waiting");
    expect(isInviteAcceptable(base, NOW)).toBe(true);
    expect(inviteStatus({ ...base, expiresAt: NOW }, NOW)).toBe("expired");
    expect(inviteStatus({ ...base, expiresAt: new Date(NOW.getTime() - 1) }, NOW)).toBe("expired");
    expect(isInviteAcceptable({ ...base, expiresAt: NOW }, NOW)).toBe(false);
    expect(inviteStatus({ ...base, joinedAt: NOW }, NOW)).toBe("joined");
    expect(isInviteAcceptable({ ...base, joinedAt: NOW }, NOW)).toBe(false);
    expect(inviteStatus({ ...base, canceledAt: NOW }, NOW)).toBe("canceled");
    expect(isInviteAcceptable({ ...base, canceledAt: NOW }, NOW)).toBe(false);
    // joined wins over an elapsed expiry; canceled wins over joined.
    expect(inviteStatus({ expiresAt: new Date(0), joinedAt: NOW, canceledAt: null }, NOW)).toBe(
      "joined",
    );
    expect(inviteStatus({ expiresAt: new Date(0), joinedAt: NOW, canceledAt: NOW }, NOW)).toBe(
      "canceled",
    );
  });
});

describe("invite label and email validation (#1320)", () => {
  it("treats the label as optional, trimmed and capped at 80 chars", () => {
    expect(parseInviteLabel(undefined)).toEqual({ ok: true, value: null });
    expect(parseInviteLabel("   ")).toEqual({ ok: true, value: null });
    expect(parseInviteLabel("  Ana  ")).toEqual({ ok: true, value: "Ana" });
    expect(parseInviteLabel("a".repeat(80))).toEqual({ ok: true, value: "a".repeat(80) });
    expect(parseInviteLabel("a".repeat(81))).toEqual({
      ok: false,
      message: "Enter a name with 80 characters or fewer.",
    });
    expect(parseInviteLabel(12).ok).toBe(false);
  });

  it("normalizes the Google email and rejects empty/malformed/oversized values", () => {
    expect(normalizeInviteEmail("  Friend@Example.com ")).toBe("friend@example.com");
    for (const value of [
      "",
      "   ",
      "not-an-email",
      "a@b",
      "@b.co",
      "a b@c.co",
      `${"a".repeat(250)}@b.co`,
      null,
    ]) {
      expect(normalizeInviteEmail(value), String(value)).toBeNull();
    }
  });

  it("maps a record to the admin payload without token, hash, email or user id", () => {
    const record = {
      id: "11111111-1111-4111-8111-111111111111",
      label: "Ana",
      status: "waiting",
      expiresAt: new Date("2026-12-29T12:00:00.000Z"),
      createdAt: NOW,
      tokenHash: "f".repeat(64),
      email: "ana@example.com",
      userId: "22222222-2222-4222-8222-222222222222",
      joinedAt: null,
      canceledAt: null,
    };
    const payload = toInviteListItem(record, NOW);
    expect(payload).toEqual({
      id: record.id,
      label: "Ana",
      status: "waiting",
      expiresAt: "2026-12-29T12:00:00.000Z",
      createdAt: NOW.toISOString(),
    });
    expect(JSON.stringify(payload)).not.toContain("tokenHash");
    expect(JSON.stringify(payload)).not.toContain("ana@example.com");
    expect(JSON.stringify(payload)).not.toContain(record.userId);
  });
});

describe("invite attempt limiters (#1320)", () => {
  it("blocks after the per-invite or per-IP limit within the window and recovers after it", () => {
    const limiter = new SlidingWindowRateLimiter(2, 1000);
    expect(limiter.allow("k", 0)).toBe(true);
    expect(limiter.allow("k", 100)).toBe(true);
    expect(limiter.allow("k", 200)).toBe(false);
    expect(limiter.allow("other", 200)).toBe(true);
    expect(limiter.allow("k", 1001)).toBe(true);
  });

  it("gives separate per-invite and per-IP buckets", () => {
    const limiters = createInviteLimiters();
    for (let i = 0; i < INVITE_ATTEMPTS_PER_INVITE; i += 1) {
      expect(limiters.perInvite.allow("hash", 1000)).toBe(true);
    }
    expect(limiters.perInvite.allow("hash", 1000)).toBe(false);
    expect(limiters.perInvite.allow("other-hash", 1000)).toBe(true);
    expect(limiters.perIp.allow("hash", 1000)).toBe(true);
  });
});

describe("invite admin configuration (#1320)", () => {
  it("requires SUPABASE_SECRET_KEY plus a Supabase URL and never falls back to a public key", () => {
    const base = {
      NEXT_PUBLIC_SUPABASE_URL: "http://auth.local",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "public-anon",
    };
    expect(readSupabaseSecretKey(base)).toBe("");
    expect(invitesConfigured(base)).toBe(false);
    expect(invitesConfigured({ ...base, SUPABASE_SERVICE_ROLE_KEY: "legacy-secret" })).toBe(false);
    expect(invitesConfigured({ ...base, SUPABASE_SECRET_KEY: " sb_secret_test " })).toBe(true);
    expect(
      invitesConfigured({ NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon", SUPABASE_SECRET_KEY: "secret" }),
    ).toBe(false);
  });
});
