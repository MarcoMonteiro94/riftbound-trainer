import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  getDb: vi.fn(),
  listFeedback: vi.fn(),
  getFeedbackStatusCounts: vi.fn(),
  createFeedback: vi.fn(),
  getFeedbackById: vi.fn(),
  updateFeedbackStatus: vi.fn(),
  attachGithubIssue: vi.fn(),
  createGithubIssue: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/lib/db", () => ({ getDb: mocks.getDb }));
vi.mock("@/lib/db/feedback", () => ({
  listFeedback: mocks.listFeedback,
  getFeedbackStatusCounts: mocks.getFeedbackStatusCounts,
  createFeedback: mocks.createFeedback,
  getFeedbackById: mocks.getFeedbackById,
  updateFeedbackStatus: mocks.updateFeedbackStatus,
  attachGithubIssue: mocks.attachGithubIssue,
}));
vi.mock("@/lib/github", () => ({ createGithubIssue: mocks.createGithubIssue }));

const { GET: GET_LIST, POST: POST_FEEDBACK } = await import("@/app/api/feedback/route");
const { GET: GET_DETAIL, PATCH: PATCH_FEEDBACK } = await import("@/app/api/feedback/[id]/route");
const { POST: POST_GITHUB_ISSUE } = await import("@/app/api/feedback/[id]/github-issue/route");

const DB = { marker: "db" };
const USER_A = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "player@riftbound.gg",
  displayName: "Player One",
};
const USER_B = {
  id: "22222222-2222-4222-8222-222222222222",
  email: "other@riftbound.gg",
  displayName: "Other Player",
};
const ADMIN = {
  id: "33333333-3333-4333-8333-333333333333",
  email: "admin@riftbound.gg",
  displayName: "Admin",
};
const FEEDBACK_ID = "44444444-4444-4444-8444-444444444444";
const CREATED_AT = new Date("2026-12-21T17:35:00.000Z");
const CONTEXT = {
  version: 1 as const,
  screen: "practice" as const,
  capturedAt: "2026-12-21T17:35:00.000Z",
  turn: 3,
  phase: "Main",
  activePlayer: "you" as const,
  status: "playing" as const,
  score: { you: 2, opponent: 1, victoryScore: 8 },
  seed: 1,
  log: "Turn 3 · You\nYou: Ended the turn",
};
const LIST_ITEM = {
  id: FEEDBACK_ID,
  userId: USER_A.id,
  displayName: "Player One",
  type: "bug" as const,
  title: "Unit stuck",
  status: "open" as const,
  githubIssueNumber: null,
  hasContext: true,
  createdAt: CREATED_AT,
};
const DETAIL = {
  id: FEEDBACK_ID,
  userId: USER_A.id,
  displayName: "Player One",
  type: "bug" as const,
  title: "Unit stuck",
  description: "It stopped moving.",
  screenshotUrl: null,
  status: "open" as const,
  adminResponse: null,
  respondedAt: null,
  respondedBy: null,
  githubIssueUrl: null,
  githubIssueNumber: null,
  context: CONTEXT,
  createdAt: CREATED_AT,
};

beforeEach(() => {
  Object.values(mocks).forEach((fn) => fn.mockReset());
  vi.stubEnv("ADMIN_EMAILS", "admin@riftbound.gg");
  mocks.getDb.mockReturnValue(DB);
  mocks.listFeedback.mockResolvedValue({
    items: [LIST_ITEM],
    total: 1,
    page: 1,
    pageSize: 20,
    totalPages: 1,
  });
  mocks.getFeedbackStatusCounts.mockResolvedValue([{ status: "open", total: 1 }]);
  mocks.getFeedbackById.mockResolvedValue(DETAIL);
  mocks.createFeedback.mockResolvedValue({ id: FEEDBACK_ID });
  mocks.updateFeedbackStatus.mockResolvedValue({
    ...DETAIL,
    status: "resolved",
    adminResponse: "Fixed",
  });
  mocks.attachGithubIssue.mockResolvedValue(true);
  mocks.createGithubIssue.mockResolvedValue({
    ok: true,
    url: "https://github.com/owner/repo/issues/7",
    number: 7,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const get = (path: string) => new Request(`http://localhost${path}`);
const send = (path: string, method: string, body: unknown) =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("GET/POST /api/feedback (#1210)", () => {
  it("returns 401 for guests and never touches the database", async () => {
    mocks.getSessionUser.mockResolvedValue(null);
    for (const response of [
      await GET_LIST(get("/api/feedback")),
      await POST_FEEDBACK(
        send("/api/feedback", "POST", { type: "bug", title: "T", description: "D" }),
      ),
    ]) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        error: "unauthorized",
        message: "Sign in to continue.",
      });
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(mocks.createFeedback).not.toHaveBeenCalled();
  });

  it("lists only the user's own feedback and counts, ignoring query identity", async () => {
    mocks.getSessionUser.mockResolvedValue(USER_A);
    const response = await GET_LIST(
      get(`/api/feedback?accountId=${USER_B.id}&userId=${USER_B.id}`),
    );
    expect(response.status).toBe(200);
    expect(mocks.listFeedback).toHaveBeenCalledWith(DB, {
      userId: USER_A.id,
      page: 1,
      pageSize: 20,
    });
    expect(mocks.getFeedbackStatusCounts).toHaveBeenCalledWith(DB, { userId: USER_A.id });
    const body = await response.json();
    expect(body).toEqual({
      admin: false,
      status: "all",
      page: 1,
      pageSize: 20,
      total: 1,
      totalPages: 1,
      counts: { all: 1, open: 1, resolved: 0, closed: 0 },
      items: [
        {
          id: FEEDBACK_ID,
          type: "bug",
          title: "Unit stuck",
          status: "open",
          githubIssueNumber: null,
          hasContext: true,
          submittedBy: "Player One",
          createdAt: CREATED_AT.toISOString(),
        },
      ],
    });
    const text = JSON.stringify(body);
    expect(text).not.toContain(USER_A.id);
    expect(text).not.toContain(USER_A.email);
    expect(text).not.toContain("userId");
  });

  it("lets an admin list everyone and passes status/page filters", async () => {
    mocks.getSessionUser.mockResolvedValue(ADMIN);
    const response = await GET_LIST(get("/api/feedback?status=resolved&page=2"));
    expect(response.status).toBe(200);
    expect(mocks.listFeedback).toHaveBeenCalledWith(DB, {
      status: "resolved",
      page: 2,
      pageSize: 20,
    });
    expect(mocks.getFeedbackStatusCounts).toHaveBeenCalledWith(DB, {});
    expect((await response.json()).admin).toBe(true);
  });

  it.each([
    ["status=bogus", "Status must be one of"],
    ["page=0", "Page must be a positive"],
    ["page=abc", "Page must be a positive"],
  ])("rejects invalid list query %s", async (query, message) => {
    mocks.getSessionUser.mockResolvedValue(USER_A);
    const response = await GET_LIST(get(`/api/feedback?${query}`));
    expect(response.status).toBe(400);
    expect((await response.json()).message).toContain(message);
    expect(mocks.listFeedback).not.toHaveBeenCalled();
  });

  it("returns a generic 500 without leaking database details", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getSessionUser.mockResolvedValue(USER_A);
    mocks.listFeedback.mockRejectedValue(new Error("connection refused postgresql://secret"));
    const response = await GET_LIST(get("/api/feedback"));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "internal_error",
      message: "Feedback is unavailable right now.",
    });
    const logged = spy.mock.calls.flat().map(String).join(" ");
    expect(logged).toContain("feedback_list_failed");
    expect(logged).not.toContain("secret");
    expect(logged).not.toContain(USER_A.email);
  });

  it("creates feedback for the session user with trimmed fields and context", async () => {
    mocks.getSessionUser.mockResolvedValue(USER_A);
    const response = await POST_FEEDBACK(
      send("/api/feedback", "POST", {
        type: "bug",
        title: "  Unit stuck  ",
        description: "  Steps…  ",
        screenshotPath: `${USER_A.id}/1.png`,
        context: CONTEXT,
      }),
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: FEEDBACK_ID });
    expect(mocks.createFeedback).toHaveBeenCalledWith(DB, {
      userId: USER_A.id,
      type: "bug",
      title: "Unit stuck",
      description: "Steps…",
      screenshotUrl: `${USER_A.id}/1.png`,
      context: CONTEXT,
    });
  });

  it.each([
    ["another account's path", `${USER_B.id}/1.png`],
    ["an external URL", "https://example.test/s.png"],
  ])("refuses %s as the screenshot (#1465)", async (_label, screenshotPath) => {
    mocks.getSessionUser.mockResolvedValue(USER_A);
    const response = await POST_FEEDBACK(
      send("/api/feedback", "POST", {
        type: "bug",
        title: "T",
        description: "D",
        screenshotPath,
      }),
    );
    expect(response.status).toBe(400);
    expect((await response.json()).message).toBe("The screenshot is invalid. Attach it again.");
    expect(mocks.createFeedback).not.toHaveBeenCalled();
  });

  it("points the detail at the site's own screenshot route (#1465)", async () => {
    mocks.getSessionUser.mockResolvedValue(USER_A);
    mocks.getFeedbackById.mockResolvedValue({ ...DETAIL, screenshotUrl: `${USER_A.id}/1.png` });
    const response = await GET_DETAIL(get(`/api/feedback/${FEEDBACK_ID}`), {
      params: Promise.resolve({ id: FEEDBACK_ID }),
    });
    expect((await response.json()).screenshotUrl).toBe(`/api/feedback/${FEEDBACK_ID}/screenshot`);
  });

  it("rejects invalid submissions with the first English validation message", async () => {
    mocks.getSessionUser.mockResolvedValue(USER_A);
    const empty = await POST_FEEDBACK(
      send("/api/feedback", "POST", { type: "bug", title: "  ", description: "D" }),
    );
    expect(empty.status).toBe(400);
    expect((await empty.json()).message).toBe("Add a title.");
    const stolen = await POST_FEEDBACK(
      send("/api/feedback", "POST", {
        type: "bug",
        title: "T",
        description: "D",
        userId: USER_B.id,
      }),
    );
    expect(stolen.status).toBe(400);
    expect(mocks.createFeedback).not.toHaveBeenCalled();
    const badJson = await POST_FEEDBACK(
      new Request("http://localhost/api/feedback", { method: "POST", body: "{" }),
    );
    expect(badJson.status).toBe(400);
    expect((await badJson.json()).message).toBe("Send a JSON body.");
  });

  it("returns 503 when the database is unavailable on create", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getSessionUser.mockResolvedValue(USER_A);
    mocks.createFeedback.mockRejectedValue(new Error("DATABASE_URL is not set"));
    const response = await POST_FEEDBACK(
      send("/api/feedback", "POST", { type: "feedback", title: "Idea", description: "More modes" }),
    );
    expect(response.status).toBe(503);
    expect((await response.json()).message).toBe(
      "Feedback couldn't be saved right now. Try again.",
    );
  });
});

describe("GET/PATCH /api/feedback/[id] (#1210)", () => {
  it("shows a detail only to its owner or an admin, with 404 for strangers", async () => {
    mocks.getSessionUser.mockResolvedValue(USER_A);
    const own = await GET_DETAIL(get(`/api/feedback/${FEEDBACK_ID}`), ctx(FEEDBACK_ID));
    expect(own.status).toBe(200);
    const ownBody = await own.json();
    expect(ownBody.admin).toBe(false);
    expect(ownBody.context).toEqual(CONTEXT);
    expect(ownBody.createdAt).toBe(CREATED_AT.toISOString());
    expect(JSON.stringify(ownBody)).not.toContain(USER_A.id);

    mocks.getSessionUser.mockResolvedValue(USER_B);
    const stranger = await GET_DETAIL(get(`/api/feedback/${FEEDBACK_ID}`), ctx(FEEDBACK_ID));
    expect(stranger.status).toBe(404);
    expect(await stranger.json()).toEqual({
      error: "not_found",
      message: "Feedback not found.",
    });

    mocks.getSessionUser.mockResolvedValue(ADMIN);
    const admin = await GET_DETAIL(get(`/api/feedback/${FEEDBACK_ID}`), ctx(FEEDBACK_ID));
    expect(admin.status).toBe(200);
    expect((await admin.json()).admin).toBe(true);
  });

  it("returns 404 for a malformed id without querying the database", async () => {
    mocks.getSessionUser.mockResolvedValue(USER_A);
    expect((await GET_DETAIL(get("/api/feedback/nope"), ctx("nope"))).status).toBe(404);
    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  it("forbids non-admin status updates and never touches the database", async () => {
    mocks.getSessionUser.mockResolvedValue(USER_A);
    const response = await PATCH_FEEDBACK(
      send(`/api/feedback/${FEEDBACK_ID}`, "PATCH", { status: "closed", response: "Done" }),
      ctx(FEEDBACK_ID),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "forbidden",
      message: "Only admins can update feedback.",
    });
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(mocks.updateFeedbackStatus).not.toHaveBeenCalled();
  });

  it("requires a response to resolve or close and returns 404 for missing feedback", async () => {
    mocks.getSessionUser.mockResolvedValue(ADMIN);
    mocks.getFeedbackById.mockResolvedValue({ ...DETAIL, adminResponse: null });
    const missing = await PATCH_FEEDBACK(
      send(`/api/feedback/${FEEDBACK_ID}`, "PATCH", { status: "resolved" }),
      ctx(FEEDBACK_ID),
    );
    expect(missing.status).toBe(400);
    expect((await missing.json()).message).toBe(
      "Write a response before resolving or closing feedback.",
    );
    expect(mocks.updateFeedbackStatus).not.toHaveBeenCalled();

    mocks.getFeedbackById.mockResolvedValue(null);
    const notFound = await PATCH_FEEDBACK(
      send(`/api/feedback/${FEEDBACK_ID}`, "PATCH", { status: "resolved", response: "Fixed" }),
      ctx(FEEDBACK_ID),
    );
    expect(notFound.status).toBe(404);
  });

  it("saves status and response for admins and returns the updated detail", async () => {
    mocks.getSessionUser.mockResolvedValue(ADMIN);
    const response = await PATCH_FEEDBACK(
      send(`/api/feedback/${FEEDBACK_ID}`, "PATCH", {
        status: "resolved",
        response: "  Fixed in #1210  ",
      }),
      ctx(FEEDBACK_ID),
    );
    expect(response.status).toBe(200);
    expect(mocks.updateFeedbackStatus).toHaveBeenCalledWith(
      DB,
      expect.objectContaining({
        id: FEEDBACK_ID,
        status: "resolved",
        adminResponse: "Fixed in #1210",
        respondedBy: ADMIN.id,
        respondedAt: expect.any(Date),
      }),
    );
    const body = await response.json();
    expect(body.admin).toBe(true);
    expect(body.status).toBe("resolved");
  });

  it("keeps the existing response when reopening without a new response", async () => {
    mocks.getSessionUser.mockResolvedValue(ADMIN);
    mocks.getFeedbackById.mockResolvedValue({
      ...DETAIL,
      status: "resolved",
      adminResponse: "Old",
    });
    mocks.updateFeedbackStatus.mockResolvedValue({
      ...DETAIL,
      status: "open",
      adminResponse: "Old",
    });
    const response = await PATCH_FEEDBACK(
      send(`/api/feedback/${FEEDBACK_ID}`, "PATCH", { status: "open" }),
      ctx(FEEDBACK_ID),
    );
    expect(response.status).toBe(200);
    expect(mocks.updateFeedbackStatus).toHaveBeenCalledWith(DB, {
      id: FEEDBACK_ID,
      status: "open",
    });
  });

  it("rejects invalid status bodies and reports unavailable writes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getSessionUser.mockResolvedValue(ADMIN);
    const invalid = await PATCH_FEEDBACK(
      send(`/api/feedback/${FEEDBACK_ID}`, "PATCH", { status: "bogus" }),
      ctx(FEEDBACK_ID),
    );
    expect(invalid.status).toBe(400);
    mocks.updateFeedbackStatus.mockRejectedValue(new Error("boom"));
    const failed = await PATCH_FEEDBACK(
      send(`/api/feedback/${FEEDBACK_ID}`, "PATCH", { status: "resolved", response: "Fixed" }),
      ctx(FEEDBACK_ID),
    );
    expect(failed.status).toBe(503);
  });
});

describe("POST /api/feedback/[id]/github-issue (#1210)", () => {
  const body = { title: "Issue", body: "Details", labels: ["bug"] };

  it("forbids non-admin users", async () => {
    mocks.getSessionUser.mockResolvedValue(USER_A);
    const response = await POST_GITHUB_ISSUE(
      send(`/api/feedback/${FEEDBACK_ID}/github-issue`, "POST", body),
      ctx(FEEDBACK_ID),
    );
    expect(response.status).toBe(403);
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(mocks.createGithubIssue).not.toHaveBeenCalled();
  });

  it("creates the issue for an admin and stores url/number on the feedback", async () => {
    mocks.getSessionUser.mockResolvedValue(ADMIN);
    const response = await POST_GITHUB_ISSUE(
      send(`/api/feedback/${FEEDBACK_ID}/github-issue`, "POST", body),
      ctx(FEEDBACK_ID),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://github.com/owner/repo/issues/7",
      number: 7,
      alreadyExists: false,
    });
    expect(mocks.createGithubIssue).toHaveBeenCalledWith(body);
    expect(mocks.attachGithubIssue).toHaveBeenCalledWith(DB, FEEDBACK_ID, {
      url: "https://github.com/owner/repo/issues/7",
      number: 7,
    });
  });

  it("is idempotent: an already linked feedback returns the link without calling GitHub", async () => {
    mocks.getSessionUser.mockResolvedValue(ADMIN);
    mocks.getFeedbackById.mockResolvedValue({
      ...DETAIL,
      githubIssueUrl: "https://github.com/owner/repo/issues/3",
      githubIssueNumber: 3,
    });
    const response = await POST_GITHUB_ISSUE(
      send(`/api/feedback/${FEEDBACK_ID}/github-issue`, "POST", body),
      ctx(FEEDBACK_ID),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://github.com/owner/repo/issues/3",
      number: 3,
      alreadyExists: true,
    });
    expect(mocks.createGithubIssue).not.toHaveBeenCalled();
    expect(mocks.attachGithubIssue).not.toHaveBeenCalled();
  });

  it("returns the GitHub API error message without breaking the page", async () => {
    mocks.getSessionUser.mockResolvedValue(ADMIN);
    mocks.createGithubIssue.mockResolvedValue({
      ok: false,
      error: "GitHub integration is not configured.",
    });
    const response = await POST_GITHUB_ISSUE(
      send(`/api/feedback/${FEEDBACK_ID}/github-issue`, "POST", body),
      ctx(FEEDBACK_ID),
    );
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "github_error",
      message: "GitHub integration is not configured.",
    });
    expect(mocks.attachGithubIssue).not.toHaveBeenCalled();
  });

  it("validates the issue input and 404s missing feedback", async () => {
    mocks.getSessionUser.mockResolvedValue(ADMIN);
    const invalid = await POST_GITHUB_ISSUE(
      send(`/api/feedback/${FEEDBACK_ID}/github-issue`, "POST", {
        title: " ",
        body: "B",
        labels: [],
      }),
      ctx(FEEDBACK_ID),
    );
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).message).toBe("Add an issue title.");
    mocks.getFeedbackById.mockResolvedValue(null);
    const missing = await POST_GITHUB_ISSUE(
      send(`/api/feedback/${FEEDBACK_ID}/github-issue`, "POST", body),
      ctx(FEEDBACK_ID),
    );
    expect(missing.status).toBe(404);
    expect(mocks.createGithubIssue).not.toHaveBeenCalled();
  });

  it("handles a lost link race without reporting a second success", async () => {
    mocks.getSessionUser.mockResolvedValue(ADMIN);
    mocks.attachGithubIssue.mockResolvedValue(false);
    mocks.getFeedbackById.mockResolvedValueOnce(DETAIL).mockResolvedValueOnce({
      ...DETAIL,
      githubIssueUrl: "https://github.com/owner/repo/issues/9",
      githubIssueNumber: 9,
    });
    const response = await POST_GITHUB_ISSUE(
      send(`/api/feedback/${FEEDBACK_ID}/github-issue`, "POST", body),
      ctx(FEEDBACK_ID),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://github.com/owner/repo/issues/9",
      number: 9,
      alreadyExists: true,
    });
  });
});
