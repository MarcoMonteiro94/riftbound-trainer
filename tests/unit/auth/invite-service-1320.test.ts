import { beforeEach, describe, expect, it, vi } from "vitest";
import { InviteAdminError, type InviteAdminClient } from "@/lib/auth/invite-admin-types";
import { SlidingWindowRateLimiter, createInviteLimiters } from "@/lib/auth/invite-rate-limit";
import { inviteStatus } from "@/lib/auth/invites";

interface Row {
  id: string;
  tokenHash: string;
  label: string | null;
  email: string | null;
  userId: string | null;
  createdBy: string;
  expiresAt: Date;
  joinedAt: Date | null;
  canceledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const state = vi.hoisted(() => ({
  rows: new Map<string, Row>(),
  nextId: 1,
  mutex: Promise.resolve() as Promise<unknown>,
}));

vi.mock("@/lib/db/invites", () => {
  const findHash = (hash: string) =>
    [...state.rows.values()].find((r) => r.tokenHash === hash) ?? null;
  return {
    createAccountInvite: async (
      _db: unknown,
      input: {
        tokenHash: string;
        label: string | null;
        createdBy: string;
        expiresAt: Date;
        now?: Date;
      },
    ) => {
      const now = input.now ?? new Date();
      const row: Row = {
        id: `invite-${state.nextId++}`,
        tokenHash: input.tokenHash,
        label: input.label,
        email: null,
        userId: null,
        createdBy: input.createdBy,
        expiresAt: input.expiresAt,
        joinedAt: null,
        canceledAt: null,
        createdAt: now,
        updatedAt: now,
      };
      state.rows.set(row.id, row);
      return { ...row };
    },
    findAccountInviteByTokenHash: async (_db: unknown, hash: string) => {
      const row = findHash(hash);
      return row ? { ...row } : null;
    },
    lockAccountInviteByTokenHash: async (_db: unknown, hash: string) => {
      const row = findHash(hash);
      return row ? { ...row } : null;
    },
    lockAccountInviteById: async (_db: unknown, id: string) => {
      const row = state.rows.get(id);
      return row ? { ...row } : null;
    },
    setAccountInviteUser: async (
      _db: unknown,
      input: { id: string; userId: string; email: string; now: Date },
    ) => {
      const row = state.rows.get(input.id)!;
      Object.assign(row, { userId: input.userId, email: input.email, updatedAt: input.now });
      return { ...row };
    },
    setAccountInviteEmail: async (
      _db: unknown,
      input: { id: string; email: string; now: Date },
    ) => {
      const row = state.rows.get(input.id)!;
      Object.assign(row, { email: input.email, updatedAt: input.now });
      return { ...row };
    },
    markAccountInviteJoined: async (_db: unknown, input: { userId: string; now: Date }) => {
      const row = [...state.rows.values()].find(
        (r) => r.userId === input.userId && r.joinedAt === null && r.canceledAt === null,
      );
      if (!row) return null;
      row.joinedAt = input.now;
      row.updatedAt = input.now;
      return { ...row };
    },
    markAccountInviteCanceled: async (_db: unknown, input: { id: string; now: Date }) => {
      const row = state.rows.get(input.id)!;
      row.canceledAt = input.now;
      row.updatedAt = input.now;
      return { ...row };
    },
    listAccountInvites: async () => [...state.rows.values()].map((row) => ({ ...row })),
  };
});

const {
  acceptInvite,
  cancelInviteForAdmin,
  createInviteForAdmin,
  findOpenInvite,
  markInviteJoinedOnLogin,
} = await import("@/lib/auth/invite-service");

const NOW = new Date("2026-12-22T12:00:00.000Z");
class FakeAdmin implements InviteAdminClient {
  readonly users = new Map<string, string>();
  readonly signedIn = new Set<string>();
  readonly taken = new Set<string>(["player@riftbound.gg"]);
  readonly createCalls: string[] = [];
  readonly updateCalls: { userId: string; email: string }[] = [];
  readonly deleteCalls: string[] = [];
  readonly getUserCalls: string[] = [];
  failDelete = false;
  failGetUser = false;
  private next = 1;

  async createUser(input: { email: string; emailConfirm: boolean }) {
    this.createCalls.push(input.email);
    if (this.taken.has(input.email)) throw new InviteAdminError("email_taken");
    const id = `user-${this.next++}`;
    this.users.set(id, input.email);
    this.taken.add(input.email);
    return { userId: id };
  }

  async getUserById(userId: string) {
    this.getUserCalls.push(userId);
    if (this.failGetUser) throw new InviteAdminError("unavailable");
    if (!this.users.has(userId)) throw new InviteAdminError("user_not_found");
    return {
      userId,
      lastSignInAt: this.signedIn.has(userId) ? "2026-12-22T12:30:00.000Z" : null,
    };
  }

  async updateUserEmail(input: { userId: string; email: string; emailConfirm: boolean }) {
    this.updateCalls.push(input);
    const current = this.users.get(input.userId);
    if (current === undefined) throw new InviteAdminError("user_not_found");
    if (current !== input.email && this.taken.has(input.email)) {
      throw new InviteAdminError("email_taken");
    }
    if (current !== input.email) {
      this.taken.delete(current);
      this.taken.add(input.email);
      this.users.set(input.userId, input.email);
    }
  }

  async deleteUser(userId: string) {
    this.deleteCalls.push(userId);
    if (this.failDelete) throw new InviteAdminError("unavailable");
    const email = this.users.get(userId);
    if (email === undefined) throw new InviteAdminError("user_not_found");
    this.users.delete(userId);
    this.taken.delete(email);
  }
}

/** Serializa as "transações" como o FOR UPDATE do Postgres. */
function fakeDb() {
  return {
    transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const previous = state.mutex;
      let release: () => void = () => {};
      state.mutex = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        return await fn({});
      } finally {
        release();
      }
    },
  };
}

const db = fakeDb();

async function newInvite(label: string | null = null, now = NOW) {
  return createInviteForAdmin(db as never, { createdBy: "admin-id", label, now });
}

function accept(
  token: string,
  email: string,
  admin: FakeAdmin,
  extra: { ip?: string; now?: Date; limiters?: ReturnType<typeof createInviteLimiters> } = {},
) {
  return acceptInvite(db as never, admin, {
    token,
    email,
    ip: extra.ip ?? "203.0.113.10",
    now: extra.now ?? NOW,
    limiters: extra.limiters ?? createInviteLimiters(),
  });
}

beforeEach(() => {
  state.rows.clear();
  state.nextId = 1;
  state.mutex = Promise.resolve();
});

describe("invite service unit behavior (#1320)", () => {
  it("two simultaneous submissions create at most one user", async () => {
    const admin = new FakeAdmin();
    const { token } = await newInvite("Race");
    const results = await Promise.all([
      accept(token, "race1@example.com", admin),
      accept(token, "race2@example.com", admin),
      accept(token, "race3@example.com", admin),
    ]);
    expect(admin.createCalls).toHaveLength(1);
    expect(admin.users.size).toBe(1);
    expect(results.every((result) => result.status === "ok")).toBe(true);
    expect([...state.rows.values()][0]?.userId).toBe("user-1");
  });

  it("corrects the created user's email until the first login and refuses afterward", async () => {
    const admin = new FakeAdmin();
    const { token } = await newInvite("Correction");
    expect(await accept(token, "typo@example.com", admin)).toMatchObject({ status: "ok" });
    expect(await accept(token, "fixed@example.com", admin)).toMatchObject({ status: "ok" });
    expect(admin.createCalls).toEqual(["typo@example.com"]);
    expect(admin.updateCalls).toEqual([
      { userId: "user-1", email: "fixed@example.com", emailConfirm: true },
    ]);
    expect([...admin.users.values()]).toEqual(["fixed@example.com"]);

    const row = [...state.rows.values()][0]!;
    const joined = await markInviteJoinedOnLogin(db as never, {
      userId: row.userId!,
      now: new Date(NOW.getTime() + 1000),
    });
    expect(inviteStatus(joined!, NOW)).toBe("joined");
    expect(await accept(token, "again@example.com", admin)).toEqual({ status: "invalid" });
    expect(await findOpenInvite(db as never, token, NOW)).toBeNull();
    expect(admin.updateCalls).toHaveLength(1);
  });

  it("does not create another user nor consume the invite when the email already has an account", async () => {
    const admin = new FakeAdmin();
    const { token } = await newInvite("Existing");
    expect(await accept(token, "player@riftbound.gg", admin)).toEqual({ status: "email_taken" });
    expect(admin.users.size).toBe(0);
    expect([...state.rows.values()][0]).toMatchObject({
      userId: null,
      email: null,
      joinedAt: null,
    });
    expect(await findOpenInvite(db as never, token, NOW)).not.toBeNull();
    expect(await accept(token, "fresh@example.com", admin)).toMatchObject({ status: "ok" });
    expect(admin.users.size).toBe(1);
  });

  it("treats unknown, expired and canceled invites as the same invalid result", async () => {
    const admin = new FakeAdmin();
    const old = new Date(NOW.getTime() - 8 * 24 * 60 * 60 * 1000);
    const expired = await newInvite("Expired", old);
    const canceled = await newInvite("Canceled");
    expect(await accept(expired.token, "late@example.com", admin)).toEqual({ status: "invalid" });
    expect(await accept("A".repeat(43), "none@example.com", admin)).toEqual({ status: "invalid" });
    await cancelInviteForAdmin(db as never, admin, {
      id: [...state.rows.values()].find((r) => r.label === "Canceled")!.id,
      now: NOW,
    });
    expect(await accept(canceled.token, "canceled@example.com", admin)).toEqual({
      status: "invalid",
    });
    expect(admin.createCalls).toEqual([]);
  });

  it("cancels waiting invites and deletes only a created user who has not joined", async () => {
    const admin = new FakeAdmin();
    const waiting = await newInvite("Waiting");
    await accept(waiting.token, "temp@example.com", admin);
    const row = [...state.rows.values()][0]!;
    expect(await cancelInviteForAdmin(db as never, admin, { id: row.id, now: NOW })).toMatchObject({
      status: "ok",
    });
    expect(admin.deleteCalls).toEqual(["user-1"]);

    admin.failDelete = false;
    const joined = await newInvite("Joined");
    await accept(joined.token, "joined@example.com", admin);
    const joinedRow = [...state.rows.values()].find((r) => r.label === "Joined")!;
    await markInviteJoinedOnLogin(db as never, { userId: joinedRow.userId!, now: NOW });
    admin.deleteCalls.length = 0;
    expect(await cancelInviteForAdmin(db as never, admin, { id: joinedRow.id, now: NOW })).toEqual({
      status: "not_waiting",
    });
    expect(admin.deleteCalls).toEqual([]);
    expect(await cancelInviteForAdmin(db as never, admin, { id: "ghost", now: NOW })).toEqual({
      status: "not_found",
    });
  });

  it("an account that already signed in is never changed by the invite and marks it Joined", async () => {
    const admin = new FakeAdmin();
    const { token } = await newInvite("Signed in");
    expect(await accept(token, "used@example.com", admin)).toMatchObject({ status: "ok" });
    const row = [...state.rows.values()][0]!;
    admin.signedIn.add(row.userId!);

    expect(await accept(token, "hijack@example.com", admin)).toEqual({ status: "invalid" });
    expect(admin.updateCalls).toEqual([]);
    expect([...admin.users.values()]).toEqual(["used@example.com"]);
    expect(inviteStatus(state.rows.get(row.id)!, NOW)).toBe("joined");
    expect(state.rows.get(row.id)?.joinedAt).toBeInstanceOf(Date);

    const cancelAdmin = new FakeAdmin();
    const second = await newInvite("Signed in cancel");
    await accept(second.token, "cancel-target@example.com", cancelAdmin);
    const secondRow = [...state.rows.values()].find((r) => r.label === "Signed in cancel")!;
    cancelAdmin.signedIn.add(secondRow.userId!);
    expect(
      await cancelInviteForAdmin(db as never, cancelAdmin, { id: secondRow.id, now: NOW }),
    ).toEqual({ status: "not_waiting" });
    expect(cancelAdmin.deleteCalls).toEqual([]);
    expect(cancelAdmin.users.has(secondRow.userId!)).toBe(true);
    expect(inviteStatus(state.rows.get(secondRow.id)!, NOW)).toBe("joined");
  });

  it("recreates a user deleted from the Auth panel on accept and points the invite to the new id", async () => {
    const admin = new FakeAdmin();
    const { token } = await newInvite("Deleted in Auth");
    expect(await accept(token, "first@example.com", admin)).toMatchObject({ status: "ok" });
    const row = [...state.rows.values()][0]!;
    admin.users.delete(row.userId!);
    admin.taken.delete("first@example.com");

    expect(await accept(token, "fixed@example.com", admin)).toEqual({
      status: "ok",
      email: "fixed@example.com",
    });
    expect(admin.createCalls).toEqual(["first@example.com", "fixed@example.com"]);
    expect(admin.updateCalls).toEqual([]);
    expect([...admin.users.values()]).toEqual(["fixed@example.com"]);
    const after = state.rows.get(row.id)!;
    expect(after.userId).toBe("user-2");
    expect(after.email).toBe("fixed@example.com");
    expect(inviteStatus(after, NOW)).toBe("waiting");
  });

  it("cancels without calling deleteUser when the Auth user was already deleted by the panel", async () => {
    const admin = new FakeAdmin();
    const { token } = await newInvite("Deleted before cancel");
    expect(await accept(token, "gone@example.com", admin)).toMatchObject({ status: "ok" });
    const row = [...state.rows.values()][0]!;
    admin.users.delete(row.userId!);
    admin.taken.delete("gone@example.com");

    const result = await cancelInviteForAdmin(db as never, admin, { id: row.id, now: NOW });
    expect(result.status).toBe("ok");
    expect(admin.deleteCalls).toEqual([]);
    const after = state.rows.get(row.id)!;
    expect(after.canceledAt).toBeInstanceOf(Date);
    expect(inviteStatus(after, NOW)).toBe("canceled");
  });

  it("returns unavailable without changing the invite or user when reading the Auth user fails", async () => {
    const admin = new FakeAdmin();
    const { token } = await newInvite("Read fails");
    expect(await accept(token, "first@example.com", admin)).toMatchObject({ status: "ok" });
    const row = [...state.rows.values()][0]!;
    admin.failGetUser = true;

    expect(await accept(token, "second@example.com", admin)).toEqual({ status: "unavailable" });
    expect(await cancelInviteForAdmin(db as never, admin, { id: row.id, now: NOW })).toEqual({
      status: "unavailable",
    });
    const after = state.rows.get(row.id)!;
    expect(after.email).toBe("first@example.com");
    expect(after.joinedAt).toBeNull();
    expect(after.canceledAt).toBeNull();
    expect(inviteStatus(after, NOW)).toBe("waiting");
    expect(admin.updateCalls).toEqual([]);
    expect(admin.deleteCalls).toEqual([]);
    expect([...admin.users.values()]).toEqual(["first@example.com"]);
  });

  it("rate-limits per invite and per IP before touching Auth", async () => {
    const admin = new FakeAdmin();
    const a = await newInvite("A");
    const b = await newInvite("B");
    const perInvite = {
      perInvite: new SlidingWindowRateLimiter(1, 60_000),
      perIp: new SlidingWindowRateLimiter(50, 60_000),
    };
    expect(await accept(a.token, "a1@example.com", admin, { limiters: perInvite })).toMatchObject({
      status: "ok",
    });
    expect(await accept(a.token, "a2@example.com", admin, { limiters: perInvite })).toEqual({
      status: "rate_limited",
    });

    const perIp = {
      perInvite: new SlidingWindowRateLimiter(50, 60_000),
      perIp: new SlidingWindowRateLimiter(1, 60_000),
    };
    expect(
      await accept(b.token, "b1@example.com", admin, { limiters: perIp, ip: "198.51.100.7" }),
    ).toMatchObject({ status: "ok" });
    expect(
      await accept((await newInvite("C")).token, "c1@example.com", admin, {
        limiters: perIp,
        ip: "198.51.100.7",
      }),
    ).toEqual({ status: "rate_limited" });
    expect(admin.createCalls).toEqual(["a1@example.com", "b1@example.com"]);
  });
});
