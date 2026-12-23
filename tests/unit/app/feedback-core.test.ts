import { describe, expect, it, vi } from "vitest";
import { isAdminEmail, parseAdminEmails } from "@/lib/admin";
import {
  BUG_REPORT_LOG_MAX_CHARS,
  FEEDBACK_SCREENSHOT_MAX_BYTES,
  bugReportContextSchema,
  clampFeedbackPage,
  defaultGithubIssueDraft,
  feedbackLandingHref,
  feedbackListHref,
  feedbackStatusCounts,
  formatBugContextMarkdown,
  formatFeedbackDate,
  parseFeedbackListParams,
  parseLabelsInput,
  submitFeedbackInputSchema,
  summarizeBugContext,
  updateFeedbackStatusInputSchema,
  validateScreenshotFile,
  type BugReportContext,
} from "@/lib/feedback";
import { createGithubIssue, githubApiBase } from "@/lib/github";
import { createScenarioController } from "@/lib/sim/client";
import { buildBugReportContext, formatMatchLogForReport } from "@/lib/sim/client/bug-report";

const CONTEXT: BugReportContext = {
  version: 1,
  screen: "practice",
  capturedAt: "2026-12-21T17:35:00.000Z",
  turn: 3,
  phase: "Main",
  activePlayer: "you",
  status: "playing",
  score: { you: 2, opponent: 1, victoryScore: 8 },
  seed: 1,
  mode: "Practice vs bot",
  decks: {
    you: { name: "Annie Starter", legend: "Annie - Dark Child", champion: "Annie - Fiery" },
    opponent: { name: "Garen Starter" },
  },
  log: "Turn 2 · You\nYou: Ended the turn\nBot: Played a unit",
};

describe("admin allowlist (#1210)", () => {
  it("parses comma-separated emails case-insensitively", () => {
    expect(parseAdminEmails(" A@b.com, c@D.com ,, ")).toEqual(["a@b.com", "c@d.com"]);
    expect(parseAdminEmails(undefined)).toEqual([]);
  });

  it("matches only the listed e-mail", () => {
    expect(isAdminEmail("ADMIN@test.com", "admin@test.com, other@test.com")).toBe(true);
    expect(isAdminEmail("player@test.com", "admin@test.com")).toBe(false);
    expect(isAdminEmail(null, "admin@test.com")).toBe(false);
    expect(isAdminEmail("admin@test.com", undefined)).toBe(false);
  });
});

describe("feedback contracts (#1210)", () => {
  it("trims and validates feedback input", () => {
    const ok = submitFeedbackInputSchema.parse({
      type: "bug",
      title: "  Unit stuck  ",
      description: "  Steps to reproduce…  ",
      context: CONTEXT,
    });
    expect(ok.title).toBe("Unit stuck");
    expect(ok.description).toBe("Steps to reproduce…");
    expect(ok.context?.turn).toBe(3);
  });

  const BASE = { type: "bug", title: "Title", description: "text" };

  it.each([
    ["whitespace title", { type: "bug", title: "   ", description: "text" }],
    ["whitespace description", { type: "bug", title: "Title", description: "  " }],
    ["too long title", { type: "bug", title: "x".repeat(201), description: "text" }],
    ["bad type", { type: "other", title: "Title", description: "text" }],
    ["external screenshot URL", { ...BASE, screenshotPath: "https://example.test/f.png" }],
    ["traversal screenshot path", { ...BASE, screenshotPath: "a/../b/1.png" }],
    ["the old screenshotUrl field", { ...BASE, screenshotUrl: "https://example.test/f.png" }],
    ["client userId", { type: "bug", title: "Title", description: "text", userId: "u" }],
  ])("rejects %s", (_label, input) => {
    expect(submitFeedbackInputSchema.safeParse(input).success).toBe(false);
  });

  it("accepts a bucket path as the screenshot", () => {
    const path = "11111111-1111-4111-8111-111111111111/1234.webp";
    expect(submitFeedbackInputSchema.parse({ ...BASE, screenshotPath: path }).screenshotPath).toBe(
      path,
    );
  });

  it("validates the bug context shape", () => {
    expect(bugReportContextSchema.parse(CONTEXT)).toEqual(CONTEXT);
    expect(
      bugReportContextSchema.safeParse({ ...CONTEXT, score: { ...CONTEXT.score, you: -1 } })
        .success,
    ).toBe(false);
    expect(bugReportContextSchema.safeParse({ ...CONTEXT, extra: 1 }).success).toBe(false);
    expect(bugReportContextSchema.safeParse({ ...CONTEXT, version: 2 }).success).toBe(false);
  });

  it("validates admin status updates", () => {
    expect(updateFeedbackStatusInputSchema.safeParse({ status: "resolved" }).success).toBe(true);
    expect(
      updateFeedbackStatusInputSchema.safeParse({ status: "resolved", response: "x".repeat(5001) })
        .success,
    ).toBe(false);
    expect(
      updateFeedbackStatusInputSchema.safeParse({ status: "closed", extra: true }).success,
    ).toBe(false);
  });

  it("parses list URL params with safe fallbacks", () => {
    expect(parseFeedbackListParams({ status: "resolved", page: "2" })).toEqual({
      status: "resolved",
      page: 2,
    });
    expect(parseFeedbackListParams({ status: "bogus", page: "-3" })).toEqual({
      status: "all",
      page: 1,
    });
    expect(parseFeedbackListParams({ status: ["open", "closed"], page: "0" })).toEqual({
      status: "open",
      page: 1,
    });
    expect(parseFeedbackListParams({})).toEqual({ status: "all", page: 1 });
    expect(feedbackListHref("all", 1)).toBe("/feedback");
    expect(feedbackListHref("open", 2)).toBe("/feedback?status=open&page=2");
  });

  it("clamps out-of-range pages and picks where a new feedback lands", () => {
    expect(clampFeedbackPage(99, 2)).toBe(2);
    expect(clampFeedbackPage(99, 0)).toBe(1);
    expect(clampFeedbackPage(1, 2)).toBe(1);
    expect(clampFeedbackPage(2, 2)).toBe(2);
    expect(feedbackLandingHref("all")).toBe("/feedback");
    expect(feedbackLandingHref("open")).toBe("/feedback?status=open");
    expect(feedbackLandingHref("resolved")).toBe("/feedback");
    expect(feedbackLandingHref("closed")).toBe("/feedback");
  });

  it("counts statuses with a sum in all", () => {
    expect(
      feedbackStatusCounts([
        { status: "open", total: 2 },
        { status: "resolved", total: 1 },
        { status: "closed", total: 3 },
        { status: "unknown", total: 9 },
      ]),
    ).toEqual({ all: 6, open: 2, resolved: 1, closed: 3 });
  });

  it("formats dates in UTC and validates screenshot files", () => {
    expect(formatFeedbackDate("2026-12-21T17:35:00.000Z")).toBe("Dec 21, 2026, 17:35 UTC");
    expect(formatFeedbackDate("2026-12-21T17:35:00.000Z", false)).toBe("Dec 21, 2026");
    expect(formatFeedbackDate("not-a-date")).toBe("—");
    expect(validateScreenshotFile({ name: "a.png", size: 10, type: "image/png" })).toBeNull();
    expect(validateScreenshotFile({ name: "a.txt", size: 10, type: "text/plain" })).toContain(
      "image file",
    );
    expect(validateScreenshotFile({ name: "a.svg", size: 10, type: "image/svg+xml" })).toContain(
      "image file",
    );
    expect(validateScreenshotFile({ name: "a.jpg", size: 10, type: "image/jpeg" })).toBeNull();
    expect(validateScreenshotFile({ name: "a.webp", size: 10, type: "image/webp" })).toBeNull();
    expect(validateScreenshotFile({ name: "a.gif", size: 10, type: "image/gif" })).toBeNull();
    expect(validateScreenshotFile({ name: "a.png", size: 0, type: "image/png" })).toContain(
      "empty",
    );
    expect(
      validateScreenshotFile({
        name: "a.png",
        size: FEEDBACK_SCREENSHOT_MAX_BYTES + 1,
        type: "image/png",
      }),
    ).toContain("5 MB");
  });

  it("summarizes and formats the bug snapshot for admins and GitHub", () => {
    const rows = summarizeBugContext({ ...CONTEXT, roomCode: "ABCD", matchId: "m-1" });
    expect(rows).toEqual(
      expect.arrayContaining([
        { label: "Screen", value: "Practice" },
        { label: "Turn", value: "3 · Main" },
        { label: "Active player", value: "You" },
        { label: "Score", value: "You 2 – 1 Opponent (first to 8)" },
        { label: "Seed", value: "1" },
        { label: "Room code", value: "ABCD" },
        { label: "Match id", value: "m-1" },
        { label: "Your deck", value: "Annie Starter — Annie - Dark Child" },
        { label: "Opponent deck", value: "Garen Starter" },
      ]),
    );
    const markdown = formatBugContextMarkdown(CONTEXT);
    expect(markdown).toContain("### Match snapshot");
    expect(markdown).toContain("**Turn:** 3 · Main");
    expect(markdown).toContain("#### Match log");
    expect(markdown).toContain("You: Ended the turn");
  });

  it("builds the editable GitHub draft with author, context and labels", () => {
    const bug = defaultGithubIssueDraft({
      type: "bug",
      title: "Unit stuck",
      description: "It stopped moving.",
      context: CONTEXT,
      submittedBy: "Player One",
    });
    expect(bug.title).toBe("[BUG] Unit stuck");
    expect(bug.labels).toBe("bug");
    expect(bug.body).toContain("It stopped moving.");
    expect(bug.body).toContain("### Match snapshot");
    expect(bug.body).toContain("You: Ended the turn");
    expect(bug.body).toContain("Submitted via Riftbound Trainer feedback by Player One.");
    const feedback = defaultGithubIssueDraft({
      type: "feedback",
      title: "Idea",
      description: "Add a mode.",
      context: null,
      submittedBy: null,
    });
    expect(feedback.title).toBe("[FEEDBACK] Idea");
    expect(feedback.labels).toBe("enhancement");
    expect(feedback.body).toContain("by a player.");
    expect(parseLabelsInput(" bug, craft , ")).toEqual(["bug", "craft"]);
    expect(parseLabelsInput("")).toEqual([]);
  });
});

describe("bug report snapshot builder (#1210)", () => {
  it("captures turn, phase, active player, score, seed, decks and readable log", () => {
    const controller = createScenarioController("main-phase");
    const view = controller.getView("p1");
    const context = buildBugReportContext({
      screen: "practice",
      view,
      log: controller.getLog(),
      defs: controller.defs,
      seat: "p1",
      opponentName: "Bot",
      seed: 1,
      mode: "Practice vs bot",
      capturedAt: "2026-12-21T17:35:00.000Z",
      decks: {
        you: { name: "Annie", legend: "Annie - Dark Child" },
        opponent: { name: "Garen" },
      },
    });
    expect(context.version).toBe(1);
    expect(context.screen).toBe("practice");
    expect(context.capturedAt).toBe("2026-12-21T17:35:00.000Z");
    expect(context.turn).toBe(1);
    expect(context.phase).toBe("Main");
    expect(context.activePlayer).toBe("you");
    expect(context.status).toBe("playing");
    expect(context.score).toEqual({
      you: view.players.p1.points,
      opponent: view.players.p2.points,
      victoryScore: view.victoryScore,
    });
    expect(context.seed).toBe(1);
    expect(context.mode).toBe("Practice vs bot");
    expect(context.decks?.you?.name).toBe("Annie");
    expect(context.log).toContain("Turn 1");
    expect(context.log).toContain("You:");
    expect(bugReportContextSchema.safeParse(context).success).toBe(true);
  });

  it("formats log lines from the viewer's side and caps long logs", () => {
    const controller = createScenarioController("main-phase");
    const view = controller.getView("p2");
    const log = formatMatchLogForReport({
      view,
      defs: controller.defs,
      log: controller.getLog(),
      seat: "p2",
      opponentName: "Bot",
    });
    expect(log.text).toContain("Turn 1");
    expect(log.truncated).toBe(false);
    const big = createScenarioController("main-phase");
    const entries = Array.from({ length: 260 }, () => ({
      intent: { type: "endTurn" as const, seat: "p1" as const },
      events: [],
      seen: { p1: {}, p2: {} },
    }));
    const longLog = formatMatchLogForReport({
      view: big.getView("p1"),
      defs: big.defs,
      log: entries,
      seat: "p1",
    });
    expect(longLog.truncated).toBe(false);
    expect(longLog.text).toBe("");
    const capped = formatMatchLogForReport({
      view: big.getView("p1"),
      defs: big.defs,
      log: [],
      seat: "p1",
    });
    expect(capped.text.length).toBeLessThanOrEqual(BUG_REPORT_LOG_MAX_CHARS);
  });

  it("marks setup snapshots with status setup (#1246)", () => {
    const controller = createScenarioController("opening");
    const context = buildBugReportContext({
      screen: "online",
      view: controller.getView("p1"),
      log: controller.getLog(),
      defs: controller.defs,
      seat: "p1",
      roomCode: "ABCD",
      seed: 7,
      mode: "Online Casual",
      capturedAt: "2026-12-22T10:00:00.000Z",
    });
    expect(context.status).toBe("setup");
    expect(context.phase).toBe("Mulligan");
    expect(summarizeBugContext(context)).toContainEqual({ label: "Status", value: "Setup" });
  });

  it("omits undefined optional fields instead of storing nulls", () => {
    const controller = createScenarioController("main-phase");
    const context = buildBugReportContext({
      screen: "online",
      view: controller.getView("p1"),
      log: controller.getLog(),
      defs: controller.defs,
      seat: "p1",
      roomCode: "ABCD",
      matchId: "match-1",
      mode: "Online Casual",
      capturedAt: "2026-12-21T17:35:00.000Z",
    });
    expect("seed" in context).toBe(false);
    expect("decks" in context).toBe(false);
    expect(context.roomCode).toBe("ABCD");
    expect(context.matchId).toBe("match-1");
  });
});

describe("GitHub issue client (#1210)", () => {
  const env = {
    GITHUB_TOKEN: "tok_test",
    GITHUB_REPO: "owner/repo",
    GITHUB_API_URL: "https://github.example.test/",
  };

  it("uses the configured API base and falls back to api.github.com", () => {
    expect(githubApiBase(env)).toBe("https://github.example.test");
    expect(githubApiBase({})).toBe("https://api.github.com");
  });

  it("reports missing configuration without calling fetch", async () => {
    const fetchImpl = vi.fn();
    const result = await createGithubIssue(
      { title: "T", body: "B", labels: ["bug"] },
      { env: {}, fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(result).toEqual({ ok: false, error: "GitHub integration is not configured." });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("posts the issue and parses url/number", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json(
        { html_url: "https://github.com/owner/repo/issues/42", number: 42 },
        { status: 201 },
      ),
    );
    const result = await createGithubIssue(
      { title: "[BUG] Stuck", body: "Steps", labels: ["bug", "craft"] },
      { env, fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(result).toEqual({
      ok: true,
      url: "https://github.com/owner/repo/issues/42",
      number: 42,
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://github.example.test/repos/owner/repo/issues",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer tok_test" }),
        body: JSON.stringify({ title: "[BUG] Stuck", body: "Steps", labels: ["bug", "craft"] }),
      }),
    );
  });

  it("surfaces GitHub API errors and unexpected shapes", async () => {
    const failed = await createGithubIssue(
      { title: "T", body: "B", labels: [] },
      {
        env,
        fetchImpl: vi.fn(
          async () => new Response("Validation Failed", { status: 422 }),
        ) as unknown as typeof fetch,
      },
    );
    expect(failed).toEqual({ ok: false, error: "GitHub API error (422): Validation Failed" });
    const shape = await createGithubIssue(
      { title: "T", body: "B", labels: [] },
      {
        env,
        fetchImpl: vi.fn(async () => Response.json({ nope: true })) as unknown as typeof fetch,
      },
    );
    expect(shape).toEqual({ ok: false, error: "Unexpected GitHub API response shape." });
  });

  it("reports timeouts as an English error", async () => {
    const fetchImpl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          });
        }),
    );
    const result = await createGithubIssue(
      { title: "T", body: "B", labels: [] },
      { env, fetchImpl: fetchImpl as unknown as typeof fetch, timeoutMs: 5 },
    );
    expect(result).toEqual({ ok: false, error: "GitHub request timed out." });
  });
});
