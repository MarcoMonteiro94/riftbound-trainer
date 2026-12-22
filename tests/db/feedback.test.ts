import { randomUUID } from "node:crypto";
import path from "node:path";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  attachGithubIssue,
  createFeedback,
  getFeedbackById,
  getFeedbackStatusCounts,
  listFeedback,
  updateFeedbackStatus,
} from "@/lib/db/feedback";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set: `pnpm test:db` needs a Postgres (see .env.example)");
}

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const dbName = `rb_feedback_test_${randomUUID().replaceAll("-", "")}`;

function withDatabase(base: string, name: string): string {
  const u = new URL(base);
  u.pathname = `/${name}`;
  return u.toString();
}

let admin: postgres.Sql;
let sql: postgres.Sql;
let db: NodePgDatabase;
let pool: Pool;
let userA: string;
let userB: string;

beforeAll(async () => {
  admin = postgres(url, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${dbName}`);
  sql = postgres(withDatabase(url, dbName), { max: 1, onnotice: () => {} });
  pool = new Pool({ connectionString: withDatabase(url, dbName), max: 1 });
  db = drizzle(pool);
  await migrate(db, { migrationsFolder: MIGRATIONS });
  userA = randomUUID();
  userB = randomUUID();
  await sql`
    insert into auth.users (id, email, raw_user_meta_data) values
      (${userA}, 'alice@test.local', '{"display_name":"Alice Player"}'::jsonb),
      (${userB}, 'bob@test.local', '{"display_name":"Bob Player"}'::jsonb)`;
});

afterAll(async () => {
  await pool?.end();
  await sql?.end();
  await admin?.unsafe(`drop database if exists ${dbName} with (force)`);
  await admin?.end();
});

const CONTEXT = {
  version: 1 as const,
  screen: "practice" as const,
  capturedAt: "2026-12-21T17:35:00.000Z",
  turn: 2,
  phase: "Main",
  activePlayer: "you" as const,
  status: "playing" as const,
  score: { you: 1, opponent: 0, victoryScore: 8 },
  seed: 7,
  log: "Turn 2 · You\nYou: Ended the turn",
};

async function asRole<T>(
  role: "authenticated" | "anon" | "service_role",
  claims: { readonly sub?: string; readonly email?: string } | null,
  options: { readonly adminEmails?: string } | undefined,
  fn: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> {
  return sql.begin(async (tx) => {
    await tx.unsafe(`set local role ${role}`);
    if (options?.adminEmails !== undefined) {
      await tx`select set_config('app.admin_emails', ${options.adminEmails}, true)`;
    }
    if (claims !== null) {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify(claims)}, true)`;
    }
    return fn(tx);
  }) as Promise<T>;
}

describe("feedback schema, constraints and RLS (#1210)", () => {
  it("creates the table with the expected columns, indexes and RLS enabled", async () => {
    const columns = await sql<{ column_name: string }[]>`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'feedback'
      order by ordinal_position`;
    expect(columns.map((row) => row.column_name)).toEqual([
      "id",
      "user_id",
      "type",
      "title",
      "description",
      "screenshot_url",
      "status",
      "admin_response",
      "responded_at",
      "responded_by",
      "github_issue_url",
      "github_issue_number",
      "context",
      "created_at",
    ]);
    const indexes = await sql<{ indexname: string }[]>`
      select indexname from pg_indexes
      where schemaname = 'public' and tablename = 'feedback'
        and indexname = any(${[
          "feedback_user_created_idx",
          "feedback_status_created_idx",
          "feedback_created_idx",
        ]})
      order by indexname`;
    expect(indexes.map((row) => row.indexname)).toEqual([
      "feedback_created_idx",
      "feedback_status_created_idx",
      "feedback_user_created_idx",
    ]);
    const rls = await sql<{ relrowsecurity: boolean }[]>`
      select relrowsecurity from pg_class where oid = 'public.feedback'::regclass`;
    expect(rls).toEqual([{ relrowsecurity: true }]);
    const policies = await sql<{ policyname: string }[]>`
      select policyname from pg_policies
      where schemaname = 'public' and tablename = 'feedback'
      order by policyname`;
    expect(policies.map((row) => row.policyname)).toEqual([
      "feedback_insert_own",
      "feedback_select_admin",
      "feedback_select_own",
      "feedback_update_admin",
    ]);
  });

  it("enforces the type, status, length and GitHub link checks", async () => {
    const base = { userId: userA, type: "bug", title: "Title", description: "Description" };
    await expect(
      sql`insert into feedback (user_id, type, title, description) values (${userA}, 'other', 'T', 'D')`,
    ).rejects.toThrow(/feedback_type_check/);
    await expect(
      sql`insert into feedback (user_id, type, title, description, status) values (${userA}, 'bug', 'T', 'D', 'done')`,
    ).rejects.toThrow(/feedback_status_check/);
    await expect(
      sql`insert into feedback (user_id, type, title, description) values (${userA}, 'bug', '   ', 'D')`,
    ).rejects.toThrow(/feedback_title_check/);
    await expect(
      sql`insert into feedback (user_id, type, title, description) values (${userA}, 'bug', ${"x".repeat(201)}, 'D')`,
    ).rejects.toThrow(/feedback_title_check/);
    await expect(
      sql`insert into feedback (user_id, type, title, description) values (${userA}, 'bug', 'T', ${"x".repeat(5001)})`,
    ).rejects.toThrow(/feedback_description_check/);
    await expect(
      sql`insert into feedback (user_id, type, title, description, github_issue_url)
          values (${userA}, 'bug', 'T', 'D', 'https://github.com/o/r/issues/1')`,
    ).rejects.toThrow(/feedback_github_issue_check/);
    await expect(
      sql`insert into feedback (user_id, type, title, description, github_issue_number)
          values (${userA}, 'bug', 'T', 'D', 1)`,
    ).rejects.toThrow(/feedback_github_issue_check/);
    const [row] = await sql<{ id: string }[]>`
      insert into feedback (user_id, type, title, description, github_issue_url, github_issue_number)
      values (${userA}, 'bug', ${base.title}, ${base.description}, 'https://github.com/o/r/issues/1', 1)
      returning id`;
    expect(row?.id).toBeTruthy();
    await sql`delete from feedback where id = ${row!.id}`;
  });

  it("RLS: users read/insert only their own rows and cannot update", async () => {
    const ownId = randomUUID();
    const otherId = randomUUID();
    await sql`insert into feedback (id, user_id, type, title, description) values
      (${ownId}, ${userA}, 'bug', 'Alice own', 'Own row'),
      (${otherId}, ${userB}, 'feedback', 'Bob own', 'Other row')`;

    const inserted = await asRole("authenticated", { sub: userA }, undefined, async (tx) => {
      const rows = await tx<{ id: string }[]>`
        insert into feedback (user_id, type, title, description)
        values (${userA}, 'feedback', 'Alice new', 'Inserted by RLS')
        returning id`;
      return rows[0]!.id;
    });
    expect(inserted).toBeTruthy();

    const visible = await asRole("authenticated", { sub: userA }, undefined, async (tx) => {
      return tx<{ id: string; title: string }[]>`select id, title from feedback order by title`;
    });
    expect(visible.map((row) => row.title).sort()).toEqual(["Alice new", "Alice own"]);
    expect(visible.some((row) => row.id === otherId)).toBe(false);

    await expect(
      asRole(
        "authenticated",
        { sub: userA },
        undefined,
        (tx) =>
          tx`insert into feedback (user_id, type, title, description)
           values (${userB}, 'bug', 'Forged', 'Other owner')`,
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      asRole(
        "authenticated",
        { sub: userA },
        undefined,
        (tx) =>
          tx`insert into feedback (user_id, type, title, description, status)
           values (${userA}, 'bug', 'Closed at insert', 'D', 'closed')`,
      ),
    ).rejects.toThrow(/row-level security/i);

    const updated = await asRole("authenticated", { sub: userA }, undefined, async (tx) => {
      return tx`update feedback set status = 'closed' where id = ${ownId} returning id`;
    });
    expect(updated).toEqual([]);
    const [stillOpen] = await sql<{ status: string }[]>`
      select status from feedback where id = ${ownId}`;
    expect(stillOpen?.status).toBe("open");

    const foreignUpdate = await asRole("authenticated", { sub: userA }, undefined, async (tx) => {
      return tx`update feedback set status = 'closed' where id = ${otherId} returning id`;
    });
    expect(foreignUpdate).toEqual([]);

    await sql`delete from feedback where id in (${ownId}, ${otherId}, ${inserted})`;
  });

  it("RLS: the admin allowlist can read every row and update status/response", async () => {
    const aId = randomUUID();
    const bId = randomUUID();
    await sql`insert into feedback (id, user_id, type, title, description) values
      (${aId}, ${userA}, 'bug', 'Alice admin target', 'D'),
      (${bId}, ${userB}, 'feedback', 'Bob admin target', 'D')`;
    const adminClaims = { sub: randomUUID(), email: "Admin@Test.Local" };

    const notAdmin = await asRole(
      "authenticated",
      adminClaims,
      { adminEmails: "other@test.local" },
      async (tx) => tx<{ id: string }[]>`select id from feedback where id in (${aId}, ${bId})`,
    );
    expect(notAdmin).toEqual([]);

    const adminSees = await asRole(
      "authenticated",
      adminClaims,
      { adminEmails: " admin@test.local , other@test.local " },
      async (tx) => tx<{ id: string }[]>`select id from feedback where id in (${aId}, ${bId})`,
    );
    expect(adminSees.map((row) => row.id).sort()).toEqual([aId, bId].sort());

    const adminUpdate = await asRole(
      "authenticated",
      adminClaims,
      { adminEmails: "admin@test.local" },
      async (tx) => {
        return tx<{ id: string; status: string }[]>`
          update feedback set status = 'resolved', admin_response = 'Fixed'
          where id = ${aId} returning id, status`;
      },
    );
    expect(adminUpdate).toEqual([{ id: aId, status: "resolved" }]);

    const check = await asRole("authenticated", { sub: userA }, undefined, async (tx) => {
      return tx<{ is_admin: boolean }[]>`select public.feedback_is_admin() as is_admin`;
    });
    expect(check).toEqual([{ is_admin: false }]);

    await sql`delete from feedback where id in (${aId}, ${bId})`;
  });
});

describe("feedback repository (#1210)", () => {
  it("creates, reads with profile name, filters, counts and paginates", async () => {
    const older = await createFeedback(db, {
      userId: userA,
      type: "bug",
      title: "Older bug",
      description: "Older description",
      context: CONTEXT,
    });
    const newer = await createFeedback(db, {
      userId: userB,
      type: "feedback",
      title: "Newer idea",
      description: "Newer description",
      screenshotUrl: "https://example.test/shot.png",
    });
    await sql`update feedback set created_at = now() - interval '1 hour' where id = ${older.id}`;

    const detail = await getFeedbackById(db, older.id);
    expect(detail).toMatchObject({
      id: older.id,
      userId: userA,
      displayName: "Alice Player",
      type: "bug",
      title: "Older bug",
      description: "Older description",
      screenshotUrl: null,
      status: "open",
      adminResponse: null,
      githubIssueUrl: null,
      githubIssueNumber: null,
      context: CONTEXT,
    });
    expect(detail?.createdAt).toBeInstanceOf(Date);
    expect(await getFeedbackById(db, randomUUID())).toBeNull();

    const all = await listFeedback(db, { pageSize: 100 });
    expect(all.items.map((item) => item.id)).toEqual([newer.id, older.id]);
    expect(all.items[0]).toMatchObject({
      hasContext: false,
      displayName: "Bob Player",
      githubIssueNumber: null,
    });
    expect(all.items[1]).toMatchObject({ hasContext: true, displayName: "Alice Player" });

    const onlyA = await listFeedback(db, { userId: userA, pageSize: 100 });
    expect(onlyA.items.map((item) => item.id)).toEqual([older.id]);
    expect(onlyA.total).toBe(1);

    const page = await listFeedback(db, { page: 1, pageSize: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.total).toBeGreaterThanOrEqual(2);
    expect(page.totalPages).toBeGreaterThanOrEqual(2);

    const lastPage = await listFeedback(db, { page: 99, pageSize: 1 });
    expect(lastPage.page).toBe(lastPage.totalPages);
    expect(lastPage.items).toHaveLength(1);
    expect(lastPage.items[0]?.id).toBe(older.id);

    const openPage = await listFeedback(db, { status: "open", pageSize: 100 });
    expect(openPage.items.every((item) => item.status === "open")).toBe(true);
    const resolvedPage = await listFeedback(db, { status: "resolved", pageSize: 100 });
    expect(resolvedPage.total).toBe(0);
    const emptyOutOfRange = await listFeedback(db, {
      status: "resolved",
      page: 99,
      pageSize: 100,
    });
    expect(emptyOutOfRange.page).toBe(1);
    expect(emptyOutOfRange.totalPages).toBe(0);
    expect(emptyOutOfRange.items).toEqual([]);

    const counts = await getFeedbackStatusCounts(db, { userId: userA });
    expect(counts).toEqual([{ status: "open", total: 1 }]);
    const allCounts = await getFeedbackStatusCounts(db);
    expect(allCounts.find((row) => row.status === "open")?.total).toBeGreaterThanOrEqual(2);

    await sql`delete from feedback where id in (${older.id}, ${newer.id})`;
  });

  it("updates status/response and attaches a GitHub issue only once", async () => {
    const created = await createFeedback(db, {
      userId: userA,
      type: "bug",
      title: "Update me",
      description: "Needs a response",
    });
    const respondedAt = new Date("2026-12-21T18:00:00.000Z");
    const updated = await updateFeedbackStatus(db, {
      id: created.id,
      status: "resolved",
      adminResponse: "Fixed in the next build.",
      respondedBy: userB,
      respondedAt,
    });
    expect(updated).toMatchObject({
      id: created.id,
      status: "resolved",
      adminResponse: "Fixed in the next build.",
      respondedBy: userB,
      respondedAt,
    });

    const reopened = await updateFeedbackStatus(db, { id: created.id, status: "open" });
    expect(reopened).toMatchObject({
      status: "open",
      adminResponse: "Fixed in the next build.",
    });
    expect(await updateFeedbackStatus(db, { id: randomUUID(), status: "closed" })).toBeNull();

    expect(
      await attachGithubIssue(db, created.id, {
        url: "https://github.com/owner/repo/issues/11",
        number: 11,
      }),
    ).toBe(true);
    expect(
      await attachGithubIssue(db, created.id, {
        url: "https://github.com/owner/repo/issues/99",
        number: 99,
      }),
    ).toBe(false);
    expect(
      await attachGithubIssue(db, randomUUID(), {
        url: "https://github.com/owner/repo/issues/12",
        number: 12,
      }),
    ).toBe(false);
    const linked = await getFeedbackById(db, created.id);
    expect(linked).toMatchObject({
      githubIssueUrl: "https://github.com/owner/repo/issues/11",
      githubIssueNumber: 11,
    });

    await sql`delete from feedback where id = ${created.id}`;
  });
});
