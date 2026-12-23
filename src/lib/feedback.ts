/**
 * Contratos puros de feedback e bug report (issue #1210): tipos, limites,
 * schemas Zod, validação do screenshot, contagem por status, formatação de
 * datas/contexto e o rascunho da issue do GitHub. Compartilhado por cliente,
 * servidor, rotas de API e testes; sem React, DB ou relógio global.
 */
import { z } from "zod";

export const FEEDBACK_TYPES = ["bug", "feedback"] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];

export const FEEDBACK_STATUSES = ["open", "resolved", "closed"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];
export type FeedbackStatusFilter = "all" | FeedbackStatus;

export const FEEDBACK_TITLE_MAX = 200;
export const FEEDBACK_DESCRIPTION_MAX = 5000;
export const FEEDBACK_RESPONSE_MAX = 5000;
export const FEEDBACK_ISSUE_TITLE_MAX = 256;
export const FEEDBACK_ISSUE_BODY_MAX = 65_536;
export const FEEDBACK_ISSUE_LABELS_MAX = 10;
export const FEEDBACK_PAGE_SIZE = 20;
export const FEEDBACK_SCREENSHOT_MAX_BYTES = 5 * 1024 * 1024;
export const BUG_REPORT_LOG_MAX_CHARS = 28_000;
const BUG_REPORT_LOG_SCHEMA_MAX = 32_000;

export const FEEDBACK_TYPE_LABELS: Readonly<Record<FeedbackType, string>> = {
  bug: "Bug report",
  feedback: "Feedback",
};

export const FEEDBACK_TYPE_SHORT_LABELS: Readonly<Record<FeedbackType, string>> = {
  bug: "Bug",
  feedback: "Feedback",
};

export const FEEDBACK_STATUS_LABELS: Readonly<Record<FeedbackStatus, string>> = {
  open: "Open",
  resolved: "Resolved",
  closed: "Closed",
};

export const FEEDBACK_STATUS_FILTER_LABELS: Readonly<Record<FeedbackStatusFilter, string>> = {
  all: "All",
  open: "Open",
  resolved: "Resolved",
  closed: "Closed",
};

export const FEEDBACK_STATUS_FILTERS: readonly FeedbackStatusFilter[] = [
  "all",
  ...FEEDBACK_STATUSES,
];

/* ---------------------------------------------------------------- */
/*  Bug report context                                              */
/* ---------------------------------------------------------------- */

export interface FeedbackDeckSummary {
  readonly name: string;
  readonly legend?: string;
  readonly champion?: string;
}

export interface BugReportContext {
  readonly version: 1;
  /** Which screen captured the snapshot. */
  readonly screen: "practice" | "online";
  /** ISO timestamp of the moment the player clicked Report a bug. */
  readonly capturedAt: string;
  /** The reporter's own turn number (same numbering as the board header). */
  readonly turn: number;
  /** Phase label in the game's vocabulary ("Main", "Beginning", "Mulligan"...). */
  readonly phase: string;
  /** Who is the active player, relative to the reporter. */
  readonly activePlayer: "you" | "opponent";
  readonly status: "setup" | "playing" | "finished";
  readonly score: {
    readonly you: number;
    readonly opponent: number;
    readonly victoryScore: number;
  };
  readonly seed?: number;
  readonly roomCode?: string;
  readonly matchId?: string;
  /** Short mode label ("Practice vs bot", "Hot-seat", "Online · Casual"...). */
  readonly mode?: string;
  readonly decks?: {
    readonly you?: FeedbackDeckSummary;
    readonly opponent?: FeedbackDeckSummary;
  };
  /** Recent readable log lines (redacted for the seat on the online table). */
  readonly log: string;
  readonly logTruncated?: boolean;
}

export const feedbackDeckSummarySchema = z.strictObject({
  name: z.string().min(1).max(120),
  legend: z.string().min(1).max(160).optional(),
  champion: z.string().min(1).max(160).optional(),
});

const isoDateTimeSchema = z
  .string()
  .max(40)
  .refine((value) => /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value)), {
    message: "Invalid timestamp.",
  });

export const bugReportContextSchema = z.strictObject({
  version: z.literal(1),
  screen: z.enum(["practice", "online"]),
  capturedAt: isoDateTimeSchema,
  turn: z.number().int().min(0).max(100_000),
  phase: z.string().min(1).max(40),
  activePlayer: z.enum(["you", "opponent"]),
  status: z.enum(["setup", "playing", "finished"]),
  score: z.strictObject({
    you: z.number().int().min(0).max(999),
    opponent: z.number().int().min(0).max(999),
    victoryScore: z.number().int().min(1).max(999),
  }),
  seed: z.number().int().min(0).max(0xffff_ffff).optional(),
  roomCode: z.string().min(1).max(32).optional(),
  matchId: z.string().min(1).max(128).optional(),
  mode: z.string().min(1).max(40).optional(),
  decks: z
    .strictObject({
      you: feedbackDeckSummarySchema.optional(),
      opponent: feedbackDeckSummarySchema.optional(),
    })
    .optional(),
  log: z.string().max(BUG_REPORT_LOG_SCHEMA_MAX),
  logTruncated: z.boolean().optional(),
});

export const SCREENSHOT_PATH_MESSAGE = "The screenshot is invalid. Attach it again.";

const SCREENSHOT_PATH =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/\d{1,16}\.(png|jpg|webp|gif)$/;

/** `{userId}/{timestamp}.{ext}`, the only shape the upload route produces (#1465). */
export function isScreenshotPath(value: string): boolean {
  return SCREENSHOT_PATH.test(value);
}

/** A screenshot path inside that account's own folder. */
export function isOwnScreenshotPath(value: string, userId: string): boolean {
  return isScreenshotPath(value) && value.startsWith(`${userId}/`);
}

/** Content type of a stored screenshot, from its extension. */
export function screenshotContentType(path: string): string {
  const ext = path.slice(path.lastIndexOf(".") + 1);
  return ext === "jpg" ? "image/jpeg" : `image/${ext}`;
}

/** Access rule of a feedback and of its screenshot: its author or an admin. */
export function canViewFeedback(
  item: { readonly userId: string },
  userId: string,
  admin: boolean,
): boolean {
  return admin || item.userId === userId;
}

function trimmedString(max: number, required: string, tooLong: string) {
  return z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1, required).max(max, tooLong));
}

export const submitFeedbackInputSchema = z.strictObject({
  type: z.enum(FEEDBACK_TYPES),
  title: trimmedString(
    FEEDBACK_TITLE_MAX,
    "Add a title.",
    `Keep the title to ${FEEDBACK_TITLE_MAX} characters or fewer.`,
  ),
  description: trimmedString(
    FEEDBACK_DESCRIPTION_MAX,
    "Describe what happened.",
    `Keep the description to ${FEEDBACK_DESCRIPTION_MAX.toLocaleString("en-US")} characters or fewer.`,
  ),
  /** Path in the screenshot bucket, as returned by the upload route (#1465). */
  screenshotPath: z
    .string()
    .refine((value) => isScreenshotPath(value), SCREENSHOT_PATH_MESSAGE)
    .optional(),
  context: bugReportContextSchema.optional(),
});
export type SubmitFeedbackInput = z.infer<typeof submitFeedbackInputSchema>;

export const updateFeedbackStatusInputSchema = z.strictObject({
  status: z.enum(FEEDBACK_STATUSES),
  response: z
    .string()
    .max(
      FEEDBACK_RESPONSE_MAX,
      `Keep the response to ${FEEDBACK_RESPONSE_MAX.toLocaleString("en-US")} characters or fewer.`,
    )
    .optional(),
});
export type UpdateFeedbackStatusInput = z.infer<typeof updateFeedbackStatusInputSchema>;

export const createFeedbackGithubIssueInputSchema = z.strictObject({
  title: trimmedString(
    FEEDBACK_ISSUE_TITLE_MAX,
    "Add an issue title.",
    `Keep the issue title to ${FEEDBACK_ISSUE_TITLE_MAX} characters or fewer.`,
  ),
  body: trimmedString(FEEDBACK_ISSUE_BODY_MAX, "Add an issue body.", "The issue body is too long."),
  labels: z
    .array(trimmedString(50, "Labels can't be empty.", "Labels must be 50 characters or fewer."))
    .max(FEEDBACK_ISSUE_LABELS_MAX, `Use at most ${FEEDBACK_ISSUE_LABELS_MAX} labels.`),
});
export type CreateFeedbackGithubIssueInput = z.infer<typeof createFeedbackGithubIssueInputSchema>;

/* ---------------------------------------------------------------- */
/*  API payloads                                                    */
/* ---------------------------------------------------------------- */

export interface FeedbackStatusCounts {
  readonly all: number;
  readonly open: number;
  readonly resolved: number;
  readonly closed: number;
}

export interface FeedbackListItemPayload {
  readonly id: string;
  readonly type: FeedbackType;
  readonly title: string;
  readonly status: FeedbackStatus;
  readonly githubIssueNumber: number | null;
  readonly hasContext: boolean;
  readonly submittedBy: string | null;
  readonly createdAt: string;
}

export interface FeedbackListRecord {
  readonly id: string;
  readonly type: FeedbackType;
  readonly title: string;
  readonly status: FeedbackStatus;
  readonly githubIssueNumber: number | null;
  readonly hasContext: boolean;
  readonly displayName: string | null;
  readonly createdAt: Date;
}

export interface FeedbackDetailRecord {
  readonly id: string;
  readonly type: FeedbackType;
  readonly title: string;
  readonly description: string;
  readonly screenshotUrl: string | null;
  readonly status: FeedbackStatus;
  readonly adminResponse: string | null;
  readonly respondedAt: Date | null;
  readonly githubIssueUrl: string | null;
  readonly githubIssueNumber: number | null;
  readonly context: BugReportContext | null;
  readonly displayName: string | null;
  readonly createdAt: Date;
}

/** Converts a repository list row into the API payload (names, no internal ids). */
export function toFeedbackListItemPayload(item: FeedbackListRecord): FeedbackListItemPayload {
  return {
    id: item.id,
    type: item.type,
    title: item.title,
    status: item.status,
    githubIssueNumber: item.githubIssueNumber,
    hasContext: item.hasContext,
    submittedBy: item.displayName,
    createdAt: item.createdAt.toISOString(),
  };
}

/** Converts a repository detail row into the API payload for the owner/admin. */
export function toFeedbackDetailPayload(
  item: FeedbackDetailRecord,
  admin: boolean,
): FeedbackDetailPayload {
  return {
    admin,
    id: item.id,
    type: item.type,
    title: item.title,
    description: item.description,
    screenshotUrl: item.screenshotUrl === null ? null : `/api/feedback/${item.id}/screenshot`,
    status: item.status,
    adminResponse: item.adminResponse,
    respondedAt: item.respondedAt === null ? null : item.respondedAt.toISOString(),
    githubIssueUrl: item.githubIssueUrl,
    githubIssueNumber: item.githubIssueNumber,
    context: item.context,
    submittedBy: item.displayName,
    createdAt: item.createdAt.toISOString(),
  };
}

export const feedbackIdSchema = z.uuid();

export interface FeedbackListPayload {
  readonly admin: boolean;
  readonly status: FeedbackStatusFilter;
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
  readonly totalPages: number;
  readonly counts: FeedbackStatusCounts;
  readonly items: readonly FeedbackListItemPayload[];
}

export interface FeedbackDetailPayload {
  readonly admin: boolean;
  readonly id: string;
  readonly type: FeedbackType;
  readonly title: string;
  readonly description: string;
  readonly screenshotUrl: string | null;
  readonly status: FeedbackStatus;
  readonly adminResponse: string | null;
  readonly respondedAt: string | null;
  readonly githubIssueUrl: string | null;
  readonly githubIssueNumber: number | null;
  readonly context: BugReportContext | null;
  readonly submittedBy: string | null;
  readonly createdAt: string;
}

export const feedbackListItemSchema = z.object({
  id: z.uuid(),
  type: z.enum(FEEDBACK_TYPES),
  title: z.string(),
  status: z.enum(FEEDBACK_STATUSES),
  githubIssueNumber: z.number().int().positive().nullable(),
  hasContext: z.boolean(),
  submittedBy: z.string().nullable(),
  createdAt: z.string(),
});

export const feedbackListPayloadSchema = z.object({
  admin: z.boolean(),
  status: z.enum(
    FEEDBACK_STATUS_FILTERS as unknown as [FeedbackStatusFilter, ...FeedbackStatusFilter[]],
  ),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().min(0),
  totalPages: z.number().int().min(0),
  counts: z.object({
    all: z.number().int().min(0),
    open: z.number().int().min(0),
    resolved: z.number().int().min(0),
    closed: z.number().int().min(0),
  }),
  items: z.array(feedbackListItemSchema),
}) satisfies z.ZodType<FeedbackListPayload>;

export const feedbackDetailPayloadSchema = z.object({
  admin: z.boolean(),
  id: z.uuid(),
  type: z.enum(FEEDBACK_TYPES),
  title: z.string(),
  description: z.string(),
  screenshotUrl: z.string().nullable(),
  status: z.enum(FEEDBACK_STATUSES),
  adminResponse: z.string().nullable(),
  respondedAt: z.string().nullable(),
  githubIssueUrl: z.string().nullable(),
  githubIssueNumber: z.number().int().positive().nullable(),
  context: bugReportContextSchema.nullable(),
  submittedBy: z.string().nullable(),
  createdAt: z.string(),
}) satisfies z.ZodType<FeedbackDetailPayload>;

export interface FeedbackGithubIssuePayload {
  readonly url: string;
  readonly number: number;
  readonly alreadyExists: boolean;
}

export const feedbackGithubIssuePayloadSchema = z.object({
  url: z.string().url(),
  number: z.number().int().positive(),
  alreadyExists: z.boolean(),
}) satisfies z.ZodType<FeedbackGithubIssuePayload>;

/* ---------------------------------------------------------------- */
/*  List URL params and counts                                      */
/* ---------------------------------------------------------------- */

function firstValue(value: string | readonly string[] | null | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return typeof value === "string" ? value : undefined;
}

export interface FeedbackListParams {
  readonly status: FeedbackStatusFilter;
  readonly page: number;
}

/** `?status=&page=` from the URL; unknown values fall back to All, page 1. */
export function parseFeedbackListParams(params: {
  readonly status?: string | readonly string[] | null | undefined;
  readonly page?: string | readonly string[] | null | undefined;
}): FeedbackListParams {
  const rawStatus = firstValue(params.status);
  const status = (FEEDBACK_STATUS_FILTERS as readonly string[]).includes(rawStatus ?? "")
    ? (rawStatus as FeedbackStatusFilter)
    : "all";
  const page = Number(firstValue(params.page));
  return {
    status,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

export function feedbackListHref(status: FeedbackStatusFilter, page = 1): string {
  const query = new URLSearchParams();
  if (status !== "all") query.set("status", status);
  if (page > 1) query.set("page", String(page));
  const search = query.toString();
  return search === "" ? "/feedback" : `/feedback?${search}`;
}

/** Clamps an out-of-range page to the last valid one (page 1 when there are no items). */
export function clampFeedbackPage(page: number, totalPages: number): number {
  const last = Math.max(1, Math.trunc(totalPages));
  return Math.min(Math.max(1, Math.trunc(page)), last);
}

/** Where the list lands after sending feedback so the new (open) item is visible. */
export function feedbackLandingHref(status: FeedbackStatusFilter): string {
  return feedbackListHref(status === "open" ? "open" : "all", 1);
}

export function feedbackStatusCounts(
  rows: readonly { readonly status: string; readonly total: number }[],
): FeedbackStatusCounts {
  const counts = { all: 0, open: 0, resolved: 0, closed: 0 };
  for (const row of rows) {
    if ((FEEDBACK_STATUSES as readonly string[]).includes(row.status)) {
      const status = row.status as FeedbackStatus;
      const total = Math.max(0, Math.trunc(row.total));
      counts[status] += total;
      counts.all += total;
    }
  }
  return counts;
}

/* ---------------------------------------------------------------- */
/*  Formatting and validation                                       */
/* ---------------------------------------------------------------- */

/** "Dec 21, 2026, 17:35 UTC" (or just the date with `withTime: false`). */
export function formatFeedbackDate(value: Date | string, withTime = true): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
  if (!withTime) return day;
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return `${day}, ${time} UTC`;
}

export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export const FEEDBACK_SCREENSHOT_BUCKET = "feedback-screenshots";

const SCREENSHOT_TYPES: Readonly<Record<string, { readonly mime: string; readonly ext: string }>> =
  {
    "image/png": { mime: "image/png", ext: "png" },
    "image/jpeg": { mime: "image/jpeg", ext: "jpg" },
    "image/jpg": { mime: "image/jpeg", ext: "jpg" },
    "image/webp": { mime: "image/webp", ext: "webp" },
    "image/gif": { mime: "image/gif", ext: "gif" },
  };

/** MIME type and extension of an allowed screenshot (PNG, JPG, WebP or GIF), or `null`. */
export function normalizeScreenshotType(
  type: string,
): { readonly mime: string; readonly ext: string } | null {
  return SCREENSHOT_TYPES[type.trim().toLowerCase()] ?? null;
}

/** Client- and server-side screenshot validation; returns an English error or `null`. */
export function validateScreenshotFile(file: {
  readonly name: string;
  readonly size: number;
  readonly type: string;
}): string | null {
  if (normalizeScreenshotType(file.type) === null) {
    return "Attach an image file (PNG, JPG, WebP or GIF).";
  }
  if (file.size <= 0) return "This file is empty.";
  if (file.size > FEEDBACK_SCREENSHOT_MAX_BYTES) {
    return `This image is ${formatFileSize(file.size)}. The limit is 5 MB.`;
  }
  return null;
}

function deckLine(deck: FeedbackDeckSummary): string {
  const parts = [deck.name];
  if (deck.legend !== undefined && deck.legend !== deck.name) parts.push(deck.legend);
  else if (deck.champion !== undefined && deck.champion !== deck.legend) parts.push(deck.champion);
  return parts.join(" — ");
}

/** Rows of the match snapshot, in display order; empty optional fields are omitted. */
export function summarizeBugContext(
  context: BugReportContext,
): readonly { readonly label: string; readonly value: string }[] {
  const rows: { label: string; value: string }[] = [];
  const add = (label: string, value: string | undefined) => {
    if (value !== undefined && value !== "") rows.push({ label, value });
  };
  add("Screen", context.screen === "practice" ? "Practice" : "Online");
  add("Captured", formatFeedbackDate(context.capturedAt));
  add("Turn", `${context.turn} · ${context.phase}`);
  add("Active player", context.activePlayer === "you" ? "You" : "Opponent");
  add(
    "Status",
    context.status === "setup" ? "Setup" : context.status === "playing" ? "Playing" : "Finished",
  );
  add(
    "Score",
    `You ${context.score.you} – ${context.score.opponent} Opponent (first to ${context.score.victoryScore})`,
  );
  add("Seed", context.seed === undefined ? undefined : String(context.seed));
  add("Room code", context.roomCode);
  add("Match id", context.matchId);
  add("Mode", context.mode);
  add("Your deck", context.decks?.you ? deckLine(context.decks.you) : undefined);
  add("Opponent deck", context.decks?.opponent ? deckLine(context.decks.opponent) : undefined);
  return rows;
}

/** Structured markdown block for the GitHub issue body (and copies). */
export function formatBugContextMarkdown(context: BugReportContext): string {
  const rows = summarizeBugContext(context).map(({ label, value }) => `- **${label}:** ${value}`);
  const log = context.log.trim();
  const logBlock = log === "" ? "_No log lines captured._" : `\`\`\`\n${log}\n\`\`\``;
  const truncation = context.logTruncated ? "\n_(Earlier log lines omitted.)_" : "";
  return ["### Match snapshot", ...rows, "", "#### Match log", logBlock + truncation].join("\n");
}

export interface GithubIssueDraft {
  readonly title: string;
  readonly body: string;
  readonly labels: string;
}

/** The editable defaults of the admin's Create GitHub issue dialog. */
export function defaultGithubIssueDraft(feedback: {
  readonly type: FeedbackType;
  readonly title: string;
  readonly description: string;
  readonly context: BugReportContext | null;
  readonly submittedBy: string | null;
}): GithubIssueDraft {
  const author = feedback.submittedBy?.trim() || "a player";
  const parts = [feedback.description.trim()];
  if (feedback.context !== null) parts.push("---", formatBugContextMarkdown(feedback.context));
  parts.push("---", `Submitted via Riftbound Trainer feedback by ${author}.`);
  return {
    title: `[${feedback.type.toUpperCase()}] ${feedback.title.trim()}`,
    body: parts.join("\n\n"),
    labels: feedback.type === "bug" ? "bug" : "enhancement",
  };
}

/** `"bug, craft"` → `["bug", "craft"]`, dropping empty entries. */
export function parseLabelsInput(raw: string): string[] {
  return raw
    .split(",")
    .map((label) => label.trim())
    .filter((label) => label.length > 0);
}
