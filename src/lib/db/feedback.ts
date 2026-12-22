/**
 * Repositório de feedback (#1210): CRUD sobre `feedback`, com join opcional em
 * `profiles` para o nome exibido. Recebe o `db` como argumento (como decks e
 * online), então roda em `pnpm test:db` e nos handlers; só o servidor chama
 * com o `getDb()` real.
 */
import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  clampFeedbackPage,
  type BugReportContext,
  type FeedbackStatus,
  type FeedbackType,
} from "@/lib/feedback";
import { feedback, profiles } from "./schema";

export type FeedbackDb = NodePgDatabase<Record<string, unknown>>;

export interface CreateFeedbackInput {
  readonly userId: string;
  readonly type: FeedbackType;
  readonly title: string;
  readonly description: string;
  readonly screenshotUrl?: string;
  readonly context?: BugReportContext;
}

export interface FeedbackListItem {
  readonly id: string;
  readonly userId: string;
  readonly displayName: string | null;
  readonly type: FeedbackType;
  readonly title: string;
  readonly status: FeedbackStatus;
  readonly githubIssueNumber: number | null;
  readonly hasContext: boolean;
  readonly createdAt: Date;
}

export interface FeedbackDetail {
  readonly id: string;
  readonly userId: string;
  readonly displayName: string | null;
  readonly type: FeedbackType;
  readonly title: string;
  readonly description: string;
  readonly screenshotUrl: string | null;
  readonly status: FeedbackStatus;
  readonly adminResponse: string | null;
  readonly respondedAt: Date | null;
  readonly respondedBy: string | null;
  readonly githubIssueUrl: string | null;
  readonly githubIssueNumber: number | null;
  readonly context: BugReportContext | null;
  readonly createdAt: Date;
}

export interface FeedbackListQuery {
  /** When set, only this user's rows; omit for the admin list (every row). */
  readonly userId?: string;
  readonly status?: FeedbackStatus;
  readonly page?: number;
  readonly pageSize?: number;
}

export interface FeedbackListPage {
  readonly items: readonly FeedbackListItem[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
}

export interface FeedbackStatusCountRow {
  readonly status: string;
  readonly total: number;
}

const listColumns = {
  id: feedback.id,
  userId: feedback.userId,
  displayName: profiles.displayName,
  type: feedback.type,
  title: feedback.title,
  status: feedback.status,
  githubIssueNumber: feedback.githubIssueNumber,
  hasContext: sql<boolean>`${feedback.context} is not null`,
  createdAt: feedback.createdAt,
};

const detailColumns = {
  id: feedback.id,
  userId: feedback.userId,
  displayName: profiles.displayName,
  type: feedback.type,
  title: feedback.title,
  description: feedback.description,
  screenshotUrl: feedback.screenshotUrl,
  status: feedback.status,
  adminResponse: feedback.adminResponse,
  respondedAt: feedback.respondedAt,
  respondedBy: feedback.respondedBy,
  githubIssueUrl: feedback.githubIssueUrl,
  githubIssueNumber: feedback.githubIssueNumber,
  context: feedback.context,
  createdAt: feedback.createdAt,
};

const toListItem = (row: {
  readonly [K in keyof typeof listColumns]: unknown;
}): FeedbackListItem => ({
  id: row.id as string,
  userId: row.userId as string,
  displayName: (row.displayName as string | null) ?? null,
  type: row.type as FeedbackType,
  title: row.title as string,
  status: row.status as FeedbackStatus,
  githubIssueNumber: (row.githubIssueNumber as number | null) ?? null,
  hasContext: row.hasContext === true,
  createdAt: row.createdAt as Date,
});

const toDetail = (row: {
  readonly [K in keyof typeof detailColumns]: unknown;
}): FeedbackDetail => ({
  id: row.id as string,
  userId: row.userId as string,
  displayName: (row.displayName as string | null) ?? null,
  type: row.type as FeedbackType,
  title: row.title as string,
  description: row.description as string,
  screenshotUrl: (row.screenshotUrl as string | null) ?? null,
  status: row.status as FeedbackStatus,
  adminResponse: (row.adminResponse as string | null) ?? null,
  respondedAt: (row.respondedAt as Date | null) ?? null,
  respondedBy: (row.respondedBy as string | null) ?? null,
  githubIssueUrl: (row.githubIssueUrl as string | null) ?? null,
  githubIssueNumber: (row.githubIssueNumber as number | null) ?? null,
  context: (row.context as BugReportContext | null) ?? null,
  createdAt: row.createdAt as Date,
});

/** Inserts a feedback row; returns its new id. */
export async function createFeedback(
  db: FeedbackDb,
  input: CreateFeedbackInput,
): Promise<{ readonly id: string }> {
  const [row] = await db
    .insert(feedback)
    .values({
      userId: input.userId,
      type: input.type,
      title: input.title,
      description: input.description,
      screenshotUrl: input.screenshotUrl ?? null,
      context: input.context ?? null,
    })
    .returning({ id: feedback.id });
  if (row === undefined) throw new Error("Feedback insert returned no row");
  return { id: row.id };
}

/** One page of feedback, newest first; `userId` scopes to a player's own rows. */
export async function listFeedback(
  db: FeedbackDb,
  query: FeedbackListQuery = {},
): Promise<FeedbackListPage> {
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.max(1, query.pageSize ?? 20);
  const owner = query.userId === undefined ? undefined : eq(feedback.userId, query.userId);
  const where =
    owner === undefined && query.status === undefined
      ? undefined
      : query.status === undefined
        ? owner
        : owner === undefined
          ? eq(feedback.status, query.status)
          : and(owner, eq(feedback.status, query.status));
  const rowsQuery = db
    .select(listColumns)
    .from(feedback)
    .leftJoin(profiles, eq(feedback.userId, profiles.id));
  const countQuery = db.select({ total: count() }).from(feedback);
  const countRows = await (where === undefined ? countQuery : countQuery.where(where));
  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = Math.ceil(total / pageSize);
  const currentPage = clampFeedbackPage(page, totalPages);
  const rows = await (where === undefined ? rowsQuery : rowsQuery.where(where))
    .orderBy(desc(feedback.createdAt), desc(feedback.id))
    .limit(pageSize)
    .offset((currentPage - 1) * pageSize);
  return {
    items: rows.map(toListItem),
    total,
    page: currentPage,
    pageSize,
    totalPages,
  };
}

/** Per-status totals for the filter chips; `userId` scopes to one player. */
export async function getFeedbackStatusCounts(
  db: FeedbackDb,
  query: { readonly userId?: string } = {},
): Promise<FeedbackStatusCountRow[]> {
  const rows = await db
    .select({ status: feedback.status, total: count() })
    .from(feedback)
    .where(query.userId === undefined ? undefined : eq(feedback.userId, query.userId))
    .groupBy(feedback.status);
  return rows.map((row) => ({ status: row.status, total: Number(row.total) }));
}

export async function getFeedbackById(db: FeedbackDb, id: string): Promise<FeedbackDetail | null> {
  const [row] = await db
    .select(detailColumns)
    .from(feedback)
    .leftJoin(profiles, eq(feedback.userId, profiles.id))
    .where(eq(feedback.id, id))
    .limit(1);
  return row === undefined ? null : toDetail(row);
}

export interface FeedbackStatusUpdate {
  readonly id: string;
  readonly status: FeedbackStatus;
  /** Trimmed response when changing it; omitted keeps the stored response. */
  readonly adminResponse?: string;
  readonly respondedBy?: string;
  readonly respondedAt?: Date;
}

/** Updates status and, when given, stores the admin response + responder. */
export async function updateFeedbackStatus(
  db: FeedbackDb,
  input: FeedbackStatusUpdate,
): Promise<FeedbackDetail | null> {
  const changes: Partial<typeof feedback.$inferInsert> = { status: input.status };
  if (input.adminResponse !== undefined) {
    changes.adminResponse = input.adminResponse;
    changes.respondedBy = input.respondedBy ?? null;
    changes.respondedAt = input.respondedAt ?? new Date();
  }
  const [row] = await db
    .update(feedback)
    .set(changes)
    .where(eq(feedback.id, input.id))
    .returning({ id: feedback.id });
  if (row === undefined) return null;
  return getFeedbackById(db, row.id);
}

export interface GithubIssueLink {
  readonly url: string;
  readonly number: number;
}

/**
 * Stores the GitHub issue link only when the feedback is not linked yet;
 * returns `true` when this call attached it (false if already linked/missing).
 * Keeps idempotency safe under concurrent requests.
 */
export async function attachGithubIssue(
  db: FeedbackDb,
  id: string,
  link: GithubIssueLink,
): Promise<boolean> {
  const rows = await db
    .update(feedback)
    .set({ githubIssueUrl: link.url, githubIssueNumber: link.number })
    .where(and(eq(feedback.id, id), isNull(feedback.githubIssueUrl)))
    .returning({ id: feedback.id });
  return rows.length > 0;
}
