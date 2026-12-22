// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BugReportContext, FeedbackDetailPayload, FeedbackListPayload } from "@/lib/feedback";

const api = vi.hoisted(() => ({
  fetchFeedbackList: vi.fn(),
  fetchFeedbackDetail: vi.fn(),
  submitFeedbackRequest: vi.fn(),
  updateFeedbackStatusRequest: vi.fn(),
  createGithubIssueRequest: vi.fn(),
  uploadFeedbackScreenshot: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: api.replace }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/feedback-api", () => ({
  fetchFeedbackList: api.fetchFeedbackList,
  fetchFeedbackDetail: api.fetchFeedbackDetail,
  submitFeedbackRequest: api.submitFeedbackRequest,
  updateFeedbackStatusRequest: api.updateFeedbackStatusRequest,
  createGithubIssueRequest: api.createGithubIssueRequest,
}));
vi.mock("@/lib/feedback-upload", () => ({
  uploadFeedbackScreenshot: api.uploadFeedbackScreenshot,
}));
vi.mock("@/lib/auth/client", () => ({ redirectToLogin: vi.fn() }));

import { FeedbackDialog } from "@/components/feedback/feedback-dialog";
import { FeedbackDetailScreen, FeedbackScreen } from "@/app/feedback/feedback-screen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  window.history.replaceState(null, "", "/");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
});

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
    you: { name: "Annie Starter", legend: "Annie - Dark Child" },
    opponent: { name: "Garen Starter" },
  },
  log: "Turn 3 · You\nYou: Ended the turn",
};

const DETAIL: FeedbackDetailPayload = {
  admin: false,
  id: "44444444-4444-4444-8444-444444444444",
  type: "bug",
  title: "Unit stuck",
  description: "It stopped moving after combat.",
  screenshotUrl: null,
  status: "open",
  adminResponse: null,
  respondedAt: null,
  githubIssueUrl: null,
  githubIssueNumber: null,
  context: CONTEXT,
  submittedBy: "Player One",
  createdAt: "2026-12-21T17:35:00.000Z",
};

function setValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const byTestId = <T extends HTMLElement = HTMLElement>(id: string, scope: ParentNode = document) =>
  scope.querySelector<T>(`[data-testid="${id}"]`);

describe("FeedbackDialog (#1210)", () => {
  it("validates, submits a bug report with its context and shows the sent state", async () => {
    const onClose = vi.fn();
    const onSubmitted = vi.fn();
    api.submitFeedbackRequest.mockResolvedValue({ id: "new-id" });
    act(() =>
      root.render(
        <FeedbackDialog
          open
          onClose={onClose}
          heading="Report a bug"
          defaultType="bug"
          context={CONTEXT}
          onSubmitted={onSubmitted}
        />,
      ),
    );
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    expect(dialog?.textContent).toContain("Report a bug");
    expect(byTestId("feedback-type-bug")?.getAttribute("aria-pressed")).toBe("true");
    const preview = byTestId("bug-context-preview");
    expect(preview?.textContent).toContain("Turn 3 · Main phase");
    expect(preview?.textContent).toContain("You 2 – 1 Opponent");
    expect(preview?.textContent).toContain("Seed 1");
    expect(preview?.textContent).toContain("2 lines");
    expect(document.activeElement).toBe(byTestId("feedback-title"));

    act(() => byTestId<HTMLButtonElement>("feedback-submit")!.click());
    expect(document.body.textContent).toContain("Add a title.");
    expect(document.body.textContent).toContain("Describe what happened.");
    expect(api.submitFeedbackRequest).not.toHaveBeenCalled();

    act(() => {
      setValue(byTestId<HTMLInputElement>("feedback-title")!, "  Unit stuck  ");
      setValue(byTestId<HTMLTextAreaElement>("feedback-description")!, "  Steps to reproduce  ");
    });
    await act(async () => {
      byTestId<HTMLButtonElement>("feedback-submit")!.click();
    });
    await flush();
    expect(api.submitFeedbackRequest).toHaveBeenCalledWith({
      type: "bug",
      title: "Unit stuck",
      description: "Steps to reproduce",
      context: CONTEXT,
    });
    expect(onSubmitted).toHaveBeenCalledWith("new-id");
    expect(document.querySelector('[role="dialog"] h2')?.textContent).toBe("Bug report sent");
    expect(document.body.textContent).toContain("Thanks — your bug report was sent.");
    act(() => byTestId<HTMLButtonElement>("feedback-sent-close")!.click());
    expect(onClose).toHaveBeenCalled();
  });

  it("submits plain feedback without a context and keeps text on server errors", async () => {
    const onClose = vi.fn();
    api.submitFeedbackRequest
      .mockRejectedValueOnce(new Error("Feedback couldn't be saved right now. Try again."))
      .mockResolvedValueOnce({ id: "plain-id" });
    act(() => root.render(<FeedbackDialog open onClose={onClose} defaultType="feedback" />));
    expect(byTestId("bug-context-preview")).toBeNull();
    expect(document.body.textContent).toContain("New feedback");
    act(() => {
      setValue(byTestId<HTMLInputElement>("feedback-title")!, "Idea");
      setValue(byTestId<HTMLTextAreaElement>("feedback-description")!, "Add a draft mode");
    });
    await act(async () => {
      byTestId<HTMLButtonElement>("feedback-submit")!.click();
    });
    await flush();
    expect(byTestId("feedback-send-error")?.textContent).toContain("couldn't be saved");
    expect(byTestId<HTMLInputElement>("feedback-title")?.value).toBe("Idea");
    await act(async () => {
      byTestId<HTMLButtonElement>("feedback-submit")!.click();
    });
    await flush();
    expect(api.submitFeedbackRequest).toHaveBeenLastCalledWith({
      type: "feedback",
      title: "Idea",
      description: "Add a draft mode",
    });
    expect(document.body.textContent).toContain("Feedback sent");
  });

  it("closes on Escape and restores focus", () => {
    const onClose = vi.fn();
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    act(() => root.render(<FeedbackDialog open onClose={onClose} />));
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
    expect(document.activeElement).toBe(opener);
    opener.remove();
    root = createRoot(container);
  });

  it("rejects a non-image or oversized screenshot before uploading", () => {
    act(() => root.render(<FeedbackDialog open onClose={vi.fn()} defaultType="bug" />));
    const input = byTestId<HTMLInputElement>("feedback-screenshot-input")!;
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    act(() => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(byTestId("feedback-file-error")?.textContent).toContain("image file");
    expect(byTestId("feedback-screenshot-file")).toBeNull();
  });
});

describe("FeedbackScreen (#1210)", () => {
  const listPayload = (admin: boolean): FeedbackListPayload => ({
    admin,
    status: "all",
    page: 1,
    pageSize: 20,
    total: 2,
    totalPages: 1,
    counts: { all: 2, open: 1, resolved: 1, closed: 0 },
    items: [
      {
        id: DETAIL.id,
        type: "bug",
        title: "Unit stuck",
        status: "open",
        githubIssueNumber: 7,
        hasContext: true,
        submittedBy: "Player One",
        createdAt: "2026-12-21T17:35:00.000Z",
      },
      {
        id: "55555555-5555-4555-8555-555555555555",
        type: "feedback",
        title: "Idea",
        status: "resolved",
        githubIssueNumber: null,
        hasContext: false,
        submittedBy: "Other Player",
        createdAt: "2026-12-20T10:00:00.000Z",
      },
    ],
  });

  it("lists the user's own feedback with counts, statuses and empty filters", async () => {
    api.fetchFeedbackList.mockResolvedValue(listPayload(false));
    act(() => root.render(<FeedbackScreen initialStatus="all" initialPage={1} admin={false} />));
    expect(byTestId("feedback-loading")).not.toBeNull();
    await flush();
    expect(api.fetchFeedbackList).toHaveBeenCalledWith(
      { status: "all", page: 1 },
      expect.anything(),
    );
    expect(byTestId("feedback-total")?.textContent).toBe("2 items");
    expect(byTestId("feedback-count-all")?.textContent).toBe("2");
    expect(byTestId("feedback-count-open")?.textContent).toBe("1");
    const items = document.querySelectorAll('[data-testid="feedback-item"]');
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain("Unit stuck");
    expect(items[0]?.textContent).toContain("Open");
    expect(items[0]?.textContent).toContain("#7");
    expect(items[0]?.textContent).toContain("Match snapshot");
    expect(items[0]?.getAttribute("href")).toBe(`/feedback/${DETAIL.id}`);
    expect(byTestId("feedback-author")).toBeNull();
    expect(byTestId("feedback-filter-all")?.getAttribute("aria-current")).toBe("page");
    expect(byTestId("feedback-filter-resolved")?.getAttribute("href")).toBe(
      "/feedback?status=resolved",
    );

    act(() => byTestId<HTMLButtonElement>("new-feedback-button")!.click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("New feedback");
    act(() => byTestId<HTMLButtonElement>("feedback-cancel")!.click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("shows authors and issue badges for admins and empty filtered states", async () => {
    api.fetchFeedbackList.mockResolvedValueOnce(listPayload(true)).mockResolvedValueOnce({
      ...listPayload(true),
      status: "closed",
      total: 0,
      totalPages: 0,
      items: [],
      counts: { all: 2, open: 1, resolved: 1, closed: 0 },
    });
    act(() => root.render(<FeedbackScreen initialStatus="all" initialPage={1} admin />));
    await flush();
    expect(byTestId("feedback-author")?.textContent).toBe("Player One");
    expect(document.body.textContent).toContain("All feedback");

    act(() => root.unmount());
    root = createRoot(container);
    act(() => root.render(<FeedbackScreen initialStatus="closed" initialPage={1} admin />));
    await flush();
    expect(byTestId("feedback-empty")?.textContent).toContain("No closed feedback");
    expect(byTestId("feedback-show-all")?.getAttribute("href")).toBe("/feedback");
  });

  it("shows an error and retries the list request", async () => {
    api.fetchFeedbackList
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce(listPayload(false));
    act(() => root.render(<FeedbackScreen initialStatus="all" initialPage={1} admin={false} />));
    await flush();
    expect(byTestId("feedback-error")?.textContent).toContain("Couldn't load feedback");
    await act(async () => {
      byTestId<HTMLButtonElement>("feedback-retry")!.click();
    });
    await flush();
    expect(byTestId("feedback-list")).not.toBeNull();
    expect(api.fetchFeedbackList).toHaveBeenCalledTimes(2);
  });

  async function submitFromList(title: string) {
    act(() => byTestId<HTMLButtonElement>("new-feedback-button")!.click());
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    act(() => {
      setValue(byTestId<HTMLInputElement>("feedback-title")!, title);
      setValue(byTestId<HTMLTextAreaElement>("feedback-description")!, "It should show below.");
    });
    await act(async () => {
      byTestId<HTMLButtonElement>("feedback-submit")!.click();
    });
    await flush();
    act(() => byTestId<HTMLButtonElement>("feedback-sent-close")!.click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  }

  it("moves a closed-filter submit to the All list where the item is listed", async () => {
    api.fetchFeedbackList.mockResolvedValue({
      ...listPayload(false),
      status: "closed",
      total: 0,
      totalPages: 0,
      items: [],
    });
    api.submitFeedbackRequest.mockResolvedValue({ id: DETAIL.id });
    act(() => root.render(<FeedbackScreen initialStatus="closed" initialPage={1} admin={false} />));
    await flush();
    expect(byTestId("feedback-empty")).not.toBeNull();

    await submitFromList("New from closed filter");
    expect(api.replace).toHaveBeenCalledWith("/feedback");
    expect(byTestId("feedback-sent-notice")?.textContent).toContain("It is listed below.");
  });

  it("moves a page-2 submit to page 1 and keeps the open filter", async () => {
    api.fetchFeedbackList.mockResolvedValue({
      ...listPayload(false),
      status: "open",
      page: 2,
      total: 21,
      totalPages: 2,
    });
    api.submitFeedbackRequest.mockResolvedValue({ id: DETAIL.id });
    act(() => root.render(<FeedbackScreen initialStatus="open" initialPage={2} admin={false} />));
    await flush();

    await submitFromList("New from page two");
    expect(api.replace).toHaveBeenCalledWith("/feedback?status=open");
  });

  it("refreshes in place when the new feedback already lands on this view", async () => {
    api.fetchFeedbackList.mockResolvedValue(listPayload(false));
    api.submitFeedbackRequest.mockResolvedValue({ id: DETAIL.id });
    act(() => root.render(<FeedbackScreen initialStatus="all" initialPage={1} admin={false} />));
    await flush();
    expect(api.fetchFeedbackList).toHaveBeenCalledTimes(1);

    await submitFromList("New on all page one");
    expect(api.replace).not.toHaveBeenCalled();
    expect(api.fetchFeedbackList).toHaveBeenCalledTimes(2);
    expect(byTestId("feedback-sent-notice")?.textContent).toContain("It is listed below.");
  });

  it("rewrites an out-of-range URL to the page the API landed on", async () => {
    api.fetchFeedbackList.mockResolvedValue({
      ...listPayload(false),
      page: 2,
      total: 21,
      totalPages: 2,
    });
    act(() => root.render(<FeedbackScreen initialStatus="all" initialPage={99} admin={false} />));
    await flush();
    expect(api.fetchFeedbackList).toHaveBeenCalledWith(
      { status: "all", page: 99 },
      expect.anything(),
    );
    expect(`${window.location.pathname}${window.location.search}`).toBe("/feedback?page=2");
    expect(byTestId("feedback-list")).not.toBeNull();
  });
});

describe("FeedbackDetailScreen (#1210)", () => {
  it("shows description, snapshot and log to the owner without admin controls", async () => {
    api.fetchFeedbackDetail.mockResolvedValue(DETAIL);
    act(() => root.render(<FeedbackDetailScreen id={DETAIL.id} />));
    expect(byTestId("feedback-detail-loading")).not.toBeNull();
    await flush();
    expect(byTestId("feedback-detail-title")?.textContent).toBe("Unit stuck");
    expect(byTestId("feedback-detail-description")?.textContent).toContain("stopped moving");
    expect(byTestId("feedback-context")).not.toBeNull();
    expect(byTestId("feedback-context-turn")?.textContent).toBe("3 · Main");
    expect(byTestId("feedback-context-score")?.textContent).toBe("You 2 – 1 Opponent (first to 8)");
    expect(byTestId("feedback-context-log")?.textContent).toContain("You: Ended the turn");
    expect(byTestId("admin-feedback-controls")).toBeNull();
    expect(byTestId("github-issue-create")).toBeNull();
    expect(byTestId("feedback-no-response")).not.toBeNull();
  });

  it("renders a not-found state for a foreign or missing feedback", async () => {
    api.fetchFeedbackDetail.mockRejectedValue(
      Object.assign(new Error("Feedback not found."), { status: 404 }),
    );
    act(() => root.render(<FeedbackDetailScreen id="missing" />));
    await flush();
    expect(byTestId("feedback-not-found")?.textContent).toContain("Feedback not found");
    expect(byTestId("feedback-detail-title")).toBeNull();
  });

  it("lets an admin answer/close feedback (response required) and create a GitHub issue", async () => {
    api.fetchFeedbackDetail.mockResolvedValue({ ...DETAIL, admin: true });
    api.updateFeedbackStatusRequest.mockResolvedValue({
      ...DETAIL,
      admin: true,
      status: "resolved",
      adminResponse: "Fixed in #1210",
      respondedAt: "2026-12-21T18:00:00.000Z",
    });
    api.createGithubIssueRequest.mockResolvedValue({
      url: "https://github.com/owner/repo/issues/7",
      number: 7,
      alreadyExists: false,
    });
    act(() => root.render(<FeedbackDetailScreen id={DETAIL.id} />));
    await flush();
    expect(byTestId("admin-feedback-controls")).not.toBeNull();
    expect(byTestId<HTMLButtonElement>("admin-status-save")?.disabled).toBe(true);

    act(() => byTestId<HTMLButtonElement>("admin-status-resolved")!.click());
    expect(byTestId("admin-status-resolved")?.getAttribute("aria-pressed")).toBe("true");
    act(() => byTestId<HTMLButtonElement>("admin-status-save")!.click());
    expect(byTestId("admin-response-error")?.textContent).toBe(
      "Write a response before resolving or closing feedback.",
    );
    expect(api.updateFeedbackStatusRequest).not.toHaveBeenCalled();

    act(() => {
      setValue(byTestId<HTMLTextAreaElement>("admin-response")!, "  Fixed in #1210  ");
    });
    await act(async () => {
      byTestId<HTMLButtonElement>("admin-status-save")!.click();
    });
    await flush();
    expect(api.updateFeedbackStatusRequest).toHaveBeenCalledWith(DETAIL.id, {
      status: "resolved",
      response: "Fixed in #1210",
    });
    expect(byTestId("admin-status-notice")?.textContent).toBe("Status updated.");
    expect(byTestId("feedback-response")?.textContent).toBe("Fixed in #1210");

    act(() => byTestId<HTMLButtonElement>("github-issue-create")!.click());
    expect(byTestId("github-issue-dialog")?.textContent).toContain("Create GitHub issue");
    const issueTitle = byTestId<HTMLInputElement>("github-issue-title")!;
    expect(issueTitle.value).toBe("[BUG] Unit stuck");
    expect(byTestId<HTMLTextAreaElement>("github-issue-body")!.value).toContain(
      "### Match snapshot",
    );
    expect(byTestId<HTMLTextAreaElement>("github-issue-body")!.value).toContain(
      "You: Ended the turn",
    );
    expect(byTestId<HTMLInputElement>("github-issue-labels")?.value).toBe("bug");
    act(() => setValue(issueTitle, "Edited issue"));
    await act(async () => {
      byTestId<HTMLButtonElement>("github-issue-submit")!.click();
    });
    await flush();
    expect(api.createGithubIssueRequest).toHaveBeenCalledWith(DETAIL.id, {
      title: "Edited issue",
      body: expect.stringContaining("### Match snapshot"),
      labels: ["bug"],
    });
    expect(byTestId("github-issue-dialog")).toBeNull();
    const link = byTestId<HTMLAnchorElement>("github-issue-link")!;
    expect(link.getAttribute("href")).toBe("https://github.com/owner/repo/issues/7");
    expect(link.textContent).toContain("View GitHub issue #7");
    expect(document.activeElement).toBe(link);
    expect(byTestId("github-issue-create")).toBeNull();
    expect(byTestId("github-issue-notice")?.textContent).toContain("#7");
  });

  it("shows the existing GitHub link instead of the create button (idempotent)", async () => {
    api.fetchFeedbackDetail.mockResolvedValue({
      ...DETAIL,
      admin: true,
      status: "resolved",
      adminResponse: "Done",
      githubIssueUrl: "https://github.com/owner/repo/issues/12",
      githubIssueNumber: 12,
    });
    act(() => root.render(<FeedbackDetailScreen id={DETAIL.id} />));
    await flush();
    expect(byTestId("github-issue-create")).toBeNull();
    const link = byTestId<HTMLAnchorElement>("github-issue-link")!;
    expect(link.getAttribute("href")).toBe("https://github.com/owner/repo/issues/12");
    expect(link.textContent).toContain("View GitHub issue #12");
  });

  it("keeps the GitHub dialog open with the API error message", async () => {
    api.fetchFeedbackDetail.mockResolvedValue({ ...DETAIL, admin: true });
    api.createGithubIssueRequest.mockRejectedValue(
      new Error("GitHub integration is not configured."),
    );
    act(() => root.render(<FeedbackDetailScreen id={DETAIL.id} />));
    await flush();
    act(() => byTestId<HTMLButtonElement>("github-issue-create")!.click());
    await act(async () => {
      byTestId<HTMLButtonElement>("github-issue-submit")!.click();
    });
    await flush();
    expect(byTestId("github-issue-error")?.textContent).toBe(
      "GitHub integration is not configured.",
    );
    expect(byTestId("github-issue-dialog")).not.toBeNull();
  });
});
