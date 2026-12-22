import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InviteAdminError, type InviteAdminClient } from "@/lib/auth/invite-admin-types";
import { generateInviteToken, hashInviteToken } from "@/lib/auth/invite-crypto";
import {
  SlidingWindowRateLimiter,
  createInviteLimiters,
  type InviteLimiters,
} from "@/lib/auth/invite-rate-limit";
import {
  acceptInvite,
  cancelInviteForAdmin,
  createInviteForAdmin,
  findOpenInvite,
  listInvitesForAdmin,
  markInviteJoinedOnLogin,
} from "@/lib/auth/invite-service";
import { inviteStatus } from "@/lib/auth/invites";
import { createAccountInvite, type InvitesDb } from "@/lib/db/invites";
import { accountInvites } from "@/lib/db/schema";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();
let testDb: TestDatabase;
let sql: postgres.Sql;
let db: InvitesDb;

const NOW = new Date("2026-12-22T12:00:00.000Z");
const ADMIN_ID = "99999999-9999-4999-8999-999999999999";

beforeAll(async () => {
  testDb = await createTestDatabase("rb_invites", { url });
  sql = testDb.sql;
  db = testDb.db as unknown as InvitesDb;
});

afterAll(async () => {
  await testDb?.drop();
});

class FakeAdmin implements InviteAdminClient {
  readonly users = new Map<string, string>();
  readonly signedIn = new Set<string>();
  readonly taken = new Set<string>(["player@riftbound.gg"]);
  readonly createCalls: string[] = [];
  readonly updateCalls: { readonly userId: string; readonly email: string }[] = [];
  readonly deleteCalls: string[] = [];
  readonly getUserCalls: string[] = [];
  failDelete = false;
  failGetUser = false;

  async createUser(input: { email: string; emailConfirm: boolean }) {
    this.createCalls.push(input.email);
    if (this.taken.has(input.email)) throw new InviteAdminError("email_taken");
    const id = randomUUID();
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
    this.updateCalls.push({ userId: input.userId, email: input.email });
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

function limiters(): InviteLimiters {
  return createInviteLimiters();
}

async function newInvite(label: string | null = null) {
  return createInviteForAdmin(db, { createdBy: ADMIN_ID, label, now: NOW });
}

async function accept(
  token: string,
  email: string,
  admin: FakeAdmin,
  options: { ip?: string; now?: Date; limiter?: InviteLimiters } = {},
) {
  return acceptInvite(db, admin, {
    token,
    email,
    ip: options.ip ?? "203.0.113.10",
    now: options.now ?? NOW,
    limiters: options.limiter ?? limiters(),
  });
}

async function insertExpiredInvite(): Promise<{ id: string; token: string }> {
  const token = generateInviteToken();
  const created = new Date(NOW.getTime() - 8 * 24 * 60 * 60 * 1000);
  const record = await createAccountInvite(db, {
    tokenHash: hashInviteToken(token),
    label: "Old",
    createdBy: ADMIN_ID,
    expiresAt: new Date(NOW.getTime() - 24 * 60 * 60 * 1000),
    now: created,
  });
  return { id: record.id, token };
}

describe("account_invites schema, RLS and grants (#1320)", () => {
  it("has RLS enabled with no policies and no grants to anon/authenticated", async () => {
    const [rel] = await sql<{ relrowsecurity: boolean }[]>`
      select relrowsecurity from pg_class where relname = 'account_invites'
    `;
    expect(rel?.relrowsecurity).toBe(true);
    const policies = await sql`
      select policyname from pg_policies where tablename = 'account_invites'
    `;
    expect(policies).toEqual([]);
    const [privileges] = await sql<{ anon: boolean; authenticated: boolean; service: boolean }[]>`
      select
        has_table_privilege('anon', 'public.account_invites', 'select') as anon,
        has_table_privilege('authenticated', 'public.account_invites', 'select') as authenticated,
        has_table_privilege('service_role', 'public.account_invites', 'select') as service
    `;
    expect(privileges).toEqual({ anon: false, authenticated: false, service: true });
  });

  it("rejects direct reads as anon/authenticated even with a verified JWT", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      await expect(
        sql.begin(async (tx) => {
          await tx.unsafe(`set local role ${role}`);
          await tx`select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111"}', true)`;
          return tx`select count(*) from account_invites`;
        }),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it("enforces token hash, label and state checks in the database", async () => {
    await expect(
      createAccountInvite(db, {
        tokenHash: "not-a-hash",
        label: null,
        createdBy: ADMIN_ID,
        expiresAt: new Date(NOW.getTime() + 1000),
        now: NOW,
      }),
    ).rejects.toThrow();
    await expect(
      createAccountInvite(db, {
        tokenHash: "b".repeat(64),
        label: "x".repeat(81),
        createdBy: ADMIN_ID,
        expiresAt: new Date(NOW.getTime() + 1000),
        now: NOW,
      }),
    ).rejects.toThrow();
  });
});

describe("invite lifecycle and service (#1320)", () => {
  it("stores only the SHA-256 hash, expires in 7 days and lists the label/status", async () => {
    const { invite, token } = await newInvite("  Ana  ");
    expect(token).toHaveLength(43);
    expect(invite.label).toBe("  Ana  ");
    expect(invite.tokenHash).toBe(hashInviteToken(token));
    expect(invite.tokenHash).not.toBe(token);
    expect(invite.expiresAt.toISOString()).toBe("2026-12-29T12:00:00.000Z");
    const [raw] = await sql<{ token_hash: string }[]>`
      select token_hash from account_invites where id = ${invite.id}
    `;
    expect(raw?.token_hash).toBe(hashInviteToken(token));
    expect(JSON.stringify(raw)).not.toContain(token);

    const listed = await listInvitesForAdmin(db);
    const found = listed.find((item) => item.id === invite.id);
    expect(found?.label).toBe("  Ana  ");
    expect(inviteStatus(found!, NOW)).toBe("waiting");
  });

  it("GET/open checks the invite read-only: repeated opens do not consume it", async () => {
    const { token } = await newInvite("Read only");
    const admin = new FakeAdmin();
    for (let i = 0; i < 3; i += 1) {
      const found = await findOpenInvite(db, token, NOW);
      expect(found?.label).toBe("Read only");
    }
    const [row] = await db
      .select()
      .from(accountInvites)
      .where(eq(accountInvites.tokenHash, hashInviteToken(token)));
    expect(row?.joinedAt).toBeNull();
    expect(row?.canceledAt).toBeNull();
    expect(row?.userId).toBeNull();
    expect(admin.createCalls).toEqual([]);
  });

  it("creating a user does not consume the link yet and corrects the email on the same user", async () => {
    const { invite, token } = await newInvite("Correction");
    const admin = new FakeAdmin();
    const first = await accept(token, "friend@example.com", admin);
    expect(first).toEqual({ status: "ok", email: "friend@example.com" });
    expect(admin.createCalls).toEqual(["friend@example.com"]);
    const afterFirst = await listInvitesForAdmin(db);
    const rowAfterFirst = afterFirst.find((item) => item.id === invite.id)!;
    expect(rowAfterFirst.email).toBe("friend@example.com");
    expect(rowAfterFirst.userId).not.toBeNull();
    expect(inviteStatus(rowAfterFirst, NOW)).toBe("waiting");
    expect(await findOpenInvite(db, token, NOW)).not.toBeNull();

    const corrected = await accept(token, "fixed@example.com", admin);
    expect(corrected).toEqual({ status: "ok", email: "fixed@example.com" });
    expect(admin.createCalls).toHaveLength(1);
    expect(admin.updateCalls).toEqual([
      { userId: rowAfterFirst.userId!, email: "fixed@example.com" },
    ]);
    expect(admin.users.size).toBe(1);
    expect([...admin.users.values()]).toEqual(["fixed@example.com"]);

    const afterCorrection = (await listInvitesForAdmin(db)).find((item) => item.id === invite.id)!;
    expect(afterCorrection.email).toBe("fixed@example.com");
    expect(afterCorrection.userId).toBe(rowAfterFirst.userId);
  });

  it("creates at most one user when the same link is submitted concurrently", async () => {
    const { token } = await newInvite("Race");
    const admin = new FakeAdmin();
    const results = await Promise.all([
      accept(token, "race1@example.com", admin),
      accept(token, "race2@example.com", admin),
      accept(token, "race3@example.com", admin),
    ]);
    expect(admin.createCalls).toHaveLength(1);
    expect(admin.users.size).toBe(1);
    expect(results.every((result) => result.status === "ok" || result.status === "invalid")).toBe(
      true,
    );
    expect(results.filter((result) => result.status === "ok").length).toBeGreaterThanOrEqual(1);
    const rows = await listInvitesForAdmin(db);
    expect(rows.filter((row) => row.tokenHash === hashInviteToken(token))).toHaveLength(1);
  });

  it("marks Joined and leaves an account that already signed in untouched on accept and cancel", async () => {
    const admin = new FakeAdmin();
    const accepted = await newInvite("Already signed in");
    expect(await accept(accepted.token, "signed@example.com", admin)).toMatchObject({
      status: "ok",
    });
    const acceptedRow = (await listInvitesForAdmin(db)).find(
      (item) => item.id === accepted.invite.id,
    )!;
    admin.signedIn.add(acceptedRow.userId!);
    expect(await accept(accepted.token, "hijack@example.com", admin)).toEqual({
      status: "invalid",
    });
    expect(admin.updateCalls).toEqual([]);
    const afterAccept = (await listInvitesForAdmin(db)).find(
      (item) => item.id === accepted.invite.id,
    )!;
    expect(inviteStatus(afterAccept, NOW)).toBe("joined");

    const canceled = await newInvite("Cancel signed in");
    expect(await accept(canceled.token, "cancel-signed@example.com", admin)).toMatchObject({
      status: "ok",
    });
    const canceledRow = (await listInvitesForAdmin(db)).find(
      (item) => item.id === canceled.invite.id,
    )!;
    admin.signedIn.add(canceledRow.userId!);
    expect(await cancelInviteForAdmin(db, admin, { id: canceledRow.id, now: NOW })).toEqual({
      status: "not_waiting",
    });
    expect(admin.deleteCalls).toEqual([]);
    expect(admin.users.has(canceledRow.userId!)).toBe(true);
    const afterCancel = (await listInvitesForAdmin(db)).find(
      (item) => item.id === canceled.invite.id,
    )!;
    expect(inviteStatus(afterCancel, NOW)).toBe("joined");
  });

  it("returns unavailable and changes nothing when the Auth user read fails", async () => {
    const admin = new FakeAdmin();
    const { invite, token } = await newInvite("Auth read fails");
    expect(await accept(token, "keep@example.com", admin)).toMatchObject({ status: "ok" });
    const row = (await listInvitesForAdmin(db)).find((item) => item.id === invite.id)!;
    admin.failGetUser = true;
    expect(await accept(token, "change@example.com", admin)).toEqual({ status: "unavailable" });
    expect(await cancelInviteForAdmin(db, admin, { id: invite.id, now: NOW })).toEqual({
      status: "unavailable",
    });
    const after = (await listInvitesForAdmin(db)).find((item) => item.id === invite.id)!;
    expect(after.email).toBe("keep@example.com");
    expect(after.joinedAt).toBeNull();
    expect(after.canceledAt).toBeNull();
    expect(inviteStatus(after, NOW)).toBe("waiting");
    expect(admin.updateCalls).toEqual([]);
    expect(admin.deleteCalls).toEqual([]);
    expect(admin.users.get(row.userId!)).toBe("keep@example.com");
  });

  it("recovers when the Auth user was deleted by the panel: accept recreates, cancel does not delete", async () => {
    const admin = new FakeAdmin();
    const accepted = await newInvite("Auth deleted accept");
    expect(await accept(accepted.token, "gone@example.com", admin)).toMatchObject({ status: "ok" });
    const row = (await listInvitesForAdmin(db)).find((item) => item.id === accepted.invite.id)!;
    admin.users.delete(row.userId!);
    admin.taken.delete("gone@example.com");
    expect(await accept(accepted.token, "new@example.com", admin)).toEqual({
      status: "ok",
      email: "new@example.com",
    });
    const afterAccept = (await listInvitesForAdmin(db)).find(
      (item) => item.id === accepted.invite.id,
    )!;
    expect(afterAccept.userId).toBeDefined();
    expect(afterAccept.userId).not.toBe(row.userId);
    expect([...admin.users.values()]).toEqual(["new@example.com"]);

    const canceled = await newInvite("Auth deleted cancel");
    expect(await accept(canceled.token, "gone-cancel@example.com", admin)).toMatchObject({
      status: "ok",
    });
    const canceledRow = (await listInvitesForAdmin(db)).find(
      (item) => item.id === canceled.invite.id,
    )!;
    admin.users.delete(canceledRow.userId!);
    admin.taken.delete("gone-cancel@example.com");
    admin.deleteCalls.length = 0;
    expect(await cancelInviteForAdmin(db, admin, { id: canceledRow.id, now: NOW })).toMatchObject({
      status: "ok",
    });
    expect(admin.deleteCalls).toEqual([]);
    const afterCancel = (await listInvitesForAdmin(db)).find(
      (item) => item.id === canceled.invite.id,
    )!;
    expect(inviteStatus(afterCancel, NOW)).toBe("canceled");
  });

  it("joins on first login and refuses reused, invalid, expired and canceled links with one result", async () => {
    const admin = new FakeAdmin();
    const { invite, token } = await newInvite("One use");
    expect(await accept(token, "used@example.com", admin)).toMatchObject({ status: "ok" });
    const row = (await listInvitesForAdmin(db)).find((item) => item.id === invite.id)!;
    const joined = await markInviteJoinedOnLogin(db, {
      userId: row.userId!,
      now: new Date(NOW.getTime() + 60_000),
    });
    expect(joined?.joinedAt).toBeInstanceOf(Date);
    expect(inviteStatus(joined!, NOW)).toBe("joined");
    // Second login does not move joined_at.
    const secondLogin = await markInviteJoinedOnLogin(db, {
      userId: row.userId!,
      now: new Date(NOW.getTime() + 120_000),
    });
    expect(secondLogin).toBeNull();

    const callsBefore = admin.createCalls.length;
    expect(await accept(token, "used@example.com", admin)).toEqual({ status: "invalid" });
    expect(await accept(generateInviteToken(), "new@example.com", admin)).toEqual({
      status: "invalid",
    });
    const expired = await insertExpiredInvite();
    expect(await findOpenInvite(db, expired.token, NOW)).toBeNull();
    expect(await accept(expired.token, "late@example.com", admin)).toEqual({
      status: "invalid",
    });
    expect(await findOpenInvite(db, token, NOW)).toBeNull();
    expect(admin.createCalls.length).toBe(callsBefore);
  });

  it("an email that already has an account does not create another user nor consume the invite", async () => {
    const { invite, token } = await newInvite("Existing");
    const admin = new FakeAdmin();
    expect(await accept(token, "player@riftbound.gg", admin)).toEqual({ status: "email_taken" });
    expect(admin.users.size).toBe(0);
    const row = (await listInvitesForAdmin(db)).find((item) => item.id === invite.id)!;
    expect(row.userId).toBeNull();
    expect(row.email).toBeNull();
    expect(inviteStatus(row, NOW)).toBe("waiting");
    expect(await findOpenInvite(db, token, NOW)).not.toBeNull();

    expect(await accept(token, "fresh@example.com", admin)).toEqual({
      status: "ok",
      email: "fresh@example.com",
    });
    expect(admin.createCalls).toEqual(["player@riftbound.gg", "fresh@example.com"]);
    expect(admin.users.size).toBe(1);
  });

  it("a correction to an email with an existing account fails without changing the created user", async () => {
    const { token } = await newInvite("Correction taken");
    const admin = new FakeAdmin();
    expect(await accept(token, "first@example.com", admin)).toMatchObject({ status: "ok" });
    expect(await accept(token, "player@riftbound.gg", admin)).toEqual({ status: "email_taken" });
    expect([...admin.users.values()]).toEqual(["first@example.com"]);
    expect(await accept(token, "second@example.com", admin)).toMatchObject({ status: "ok" });
    expect([...admin.users.values()]).toEqual(["second@example.com"]);
  });

  it("cancels waiting invites and removes only users who never signed in", async () => {
    const admin = new FakeAdmin();
    const withoutUser = await newInvite("No user yet");
    const canceledWithout = await cancelInviteForAdmin(db, admin, {
      id: withoutUser.invite.id,
      now: NOW,
    });
    expect(canceledWithout.status).toBe("ok");
    if (canceledWithout.status === "ok") {
      expect(canceledWithout.invite.canceledAt).toBeInstanceOf(Date);
      expect(inviteStatus(canceledWithout.invite, NOW)).toBe("canceled");
    }
    expect(admin.deleteCalls).toEqual([]);
    expect(await accept(withoutUser.token, "x@example.com", admin)).toEqual({ status: "invalid" });
    expect(await cancelInviteForAdmin(db, admin, { id: withoutUser.invite.id, now: NOW })).toEqual({
      status: "not_waiting",
    });

    const created = await newInvite("Created user");
    const accepted = await accept(created.token, "temp@example.com", admin);
    expect(accepted).toMatchObject({ status: "ok" });
    const row = (await listInvitesForAdmin(db)).find((item) => item.id === created.invite.id)!;
    const userId = row.userId!;
    expect(admin.users.has(userId)).toBe(true);

    const canceled = await cancelInviteForAdmin(db, admin, {
      id: created.invite.id,
      now: new Date(NOW.getTime() + 1000),
    });
    expect(canceled.status).toBe("ok");
    expect(admin.deleteCalls).toEqual([userId]);
    expect(admin.users.has(userId)).toBe(false);
    expect(await accept(created.token, "temp@example.com", admin)).toEqual({ status: "invalid" });

    const joinedInvite = await newInvite("Joined user");
    expect(await accept(joinedInvite.token, "joined@example.com", admin)).toMatchObject({
      status: "ok",
    });
    const joinedRow = (await listInvitesForAdmin(db)).find(
      (item) => item.id === joinedInvite.invite.id,
    )!;
    await markInviteJoinedOnLogin(db, { userId: joinedRow.userId!, now: NOW });
    admin.deleteCalls.length = 0;
    expect(await cancelInviteForAdmin(db, admin, { id: joinedInvite.invite.id, now: NOW })).toEqual(
      { status: "not_waiting" },
    );
    expect(admin.deleteCalls).toEqual([]);
    expect(admin.users.has(joinedRow.userId!)).toBe(true);

    expect(
      await cancelInviteForAdmin(db, admin, {
        id: "11111111-1111-4111-8111-111111111111",
        now: NOW,
      }),
    ).toEqual({ status: "not_found" });

    const failInvite = await newInvite("Delete fails");
    await accept(failInvite.token, "faildelete@example.com", admin);
    admin.failDelete = true;
    expect(await cancelInviteForAdmin(db, admin, { id: failInvite.invite.id, now: NOW })).toEqual({
      status: "unavailable",
    });
    const stillWaiting = (await listInvitesForAdmin(db)).find(
      (item) => item.id === failInvite.invite.id,
    )!;
    expect(inviteStatus(stillWaiting, NOW)).toBe("waiting");
  });

  it("rate-limits attempts per invite and per IP without touching Auth", async () => {
    const admin = new FakeAdmin();
    const { token } = await newInvite("Limited");
    const perInvite = {
      perInvite: new SlidingWindowRateLimiter(1, 60_000),
      perIp: new SlidingWindowRateLimiter(50, 60_000),
    };
    expect(await accept(token, "one@example.com", admin, { limiter: perInvite })).toMatchObject({
      status: "ok",
    });
    expect(await accept(token, "two@example.com", admin, { limiter: perInvite })).toEqual({
      status: "rate_limited",
    });
    expect(admin.createCalls).toEqual(["one@example.com"]);

    const ipFirst = await newInvite("IP limited 1");
    const ipSecond = await newInvite("IP limited 2");
    const perIp = {
      perInvite: new SlidingWindowRateLimiter(50, 60_000),
      perIp: new SlidingWindowRateLimiter(1, 60_000),
    };
    expect(
      await accept(ipFirst.token, "ip1@example.com", admin, {
        limiter: perIp,
        ip: "198.51.100.5",
      }),
    ).toMatchObject({ status: "ok" });
    expect(
      await accept(ipSecond.token, "ip2@example.com", admin, {
        limiter: perIp,
        ip: "198.51.100.5",
      }),
    ).toEqual({ status: "rate_limited" });
    expect(
      await accept(ipSecond.token, "ip3@example.com", admin, {
        limiter: perIp,
        ip: "198.51.100.9",
      }),
    ).toMatchObject({ status: "ok" });
  });
});
