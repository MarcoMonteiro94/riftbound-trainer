/**
 * E2E da área de feedback e do botão de bug report (issue #1210):
 * - usuário comum envia feedback e só vê os seus; detalhe de outro devolve 404;
 * - admin vê todos, filtra por status, responde/resolve (resposta obrigatória),
 *   cria issue no GitHub (mock local) e o link fica salvo/idempotente;
 * - botão "Report a bug" no board Practice (desktop 1440 e mobile 390) abre o
 *   diálogo com snapshot do momento (turno/fase/placar/seed/log) e o admin vê
 *   tudo no detalhe.
 *
 * O banco de E2E/CI é local (mock Supabase + Postgres das migrations); cada
 * teste limpa os próprios feedbacks no afterEach.
 */
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import {
  AUTH_STATE_PATH,
  AUTH_STATE_PATHS,
  E2E_EXTRA_ACCOUNTS,
  E2E_PLAYER_EMAIL,
  E2E_PLAYER_ID,
} from "./support/auth-state";
import { expectFeedbackItemInList } from "./support/feedback-list";
import { openMenu, waitForBoard } from "./helpers";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const DB_URL = process.env.DATABASE_URL;
const ADMIN_ID = E2E_PLAYER_ID;
const ADMIN_EMAIL = E2E_PLAYER_EMAIL;
const USER = E2E_EXTRA_ACCOUNTS[0]!;
const USER_STATE_PATH = AUTH_STATE_PATHS[1]!;
const MOCK_GITHUB_REPO = "test/repo";

let sql: postgres.Sql | null = null;
const createdTitles: string[] = [];

function tag(prefix: string): string {
  return `${prefix} ${test.info().project.name} ${randomUUID().slice(0, 8)}`;
}

async function db(): Promise<postgres.Sql> {
  if (sql === null) sql = postgres(DB_URL!, { max: 1, onnotice: () => {} });
  return sql;
}

async function feedbackIdByTitle(title: string): Promise<string> {
  const rows = await (await db())<{ id: string }[]>`
    select id from feedback where title = ${title} limit 1`;
  expect(rows[0]?.id, `feedback row for ${title}`).toBeTruthy();
  return rows[0]!.id;
}

async function seedAuthUser(id: string, email: string, name: string) {
  const conn = await db();
  await conn`
    insert into auth.users (id, email, raw_user_meta_data)
    values (${id}, ${email}, ${JSON.stringify({ display_name: name })}::jsonb)
    on conflict (id) do nothing`;
  await conn`
    insert into profiles (id, display_name) values (${id}, ${name})
    on conflict (id) do update set display_name = excluded.display_name`;
}

async function seedFeedback(input: {
  readonly userId: string;
  readonly type: "bug" | "feedback";
  readonly title: string;
  readonly description: string;
  readonly screenshotUrl?: string;
  readonly context?: unknown;
}): Promise<string> {
  const conn = await db();
  const id = randomUUID();
  await conn`
    insert into feedback (id, user_id, type, title, description, screenshot_url, context)
    values (
      ${id}, ${input.userId}, ${input.type}, ${input.title}, ${input.description},
      ${input.screenshotUrl ?? null},
      ${input.context === undefined ? null : JSON.stringify(input.context)}::jsonb
    )`;
  return id;
}

async function openPractice(page: Page) {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
  await page.goto("/practice?seed=1&vs=bot&first=p1&setup=auto&level=facil");
  await page.getByRole("button", { name: "Keep hand" }).click();
  const start = page.getByRole("button", { name: "Start game" });
  const turn = page
    .locator("header")
    .getByText(/^Turn 1/)
    .first();
  await expect(start.or(turn)).toBeVisible({ timeout: 20_000 });
  if (await start.isVisible().catch(() => false)) await start.click();
  await expect(turn).toBeVisible({ timeout: 20_000 });
  await waitForBoard(page);
}

async function pageOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

test.skip(DB_URL === undefined, "feedback E2E needs DATABASE_URL (local/CI Postgres).");

test.beforeAll(async () => {
  if (DB_URL === undefined) return;
  await seedAuthUser(ADMIN_ID, ADMIN_EMAIL, "Player One");
  await seedAuthUser(USER.id, USER.email, "E2E Player 1");
});

test.afterEach(async () => {
  if (DB_URL === undefined || createdTitles.length === 0) return;
  await (await db())`delete from feedback where title = any(${createdTitles})`;
  createdTitles.length = 0;
});

test.afterAll(async () => {
  await sql?.end();
  sql = null;
});

test.describe("regular player", () => {
  test.use({ storageState: USER_STATE_PATH });

  test("submits feedback, sees only their own, and cannot use admin actions", async ({ page }) => {
    const foreignTitle = tag("Foreign admin feedback");
    const ownTitle = tag("My feedback");
    createdTitles.push(foreignTitle, ownTitle);
    const foreignId = await seedFeedback({
      userId: ADMIN_ID,
      type: "bug",
      title: foreignTitle,
      description: "Admin-only description that must not leak to another player.",
    });

    await page.goto("/feedback");
    await expect(page.getByTestId("feedback-page")).toBeVisible();
    await expect(page.getByTestId("feedback-loading")).toHaveCount(0);
    await expect(
      page.getByTestId("feedback-list").or(page.getByTestId("feedback-empty")),
    ).toBeVisible();
    await expect(page.getByText(foreignTitle)).toHaveCount(0);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

    await page.getByTestId("new-feedback-button").click();
    const dialog = page.getByTestId("feedback-dialog");
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("feedback-type-feedback")).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await page.getByTestId("feedback-submit").click();
    await expect(dialog.getByText("Add a title.")).toBeVisible();
    await expect(dialog.getByText("Describe what happened.")).toBeVisible();

    await page.getByTestId("feedback-type-bug").click();
    await expect(page.getByTestId("feedback-type-bug")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("feedback-title").fill(ownTitle);
    await page.getByTestId("feedback-description").fill("The score notice bounced twice.");
    await page.getByTestId("feedback-submit").click();
    await expect(page.getByTestId("feedback-sent")).toBeVisible();
    await expect(dialog).toContainText("Bug report sent");
    await expect(dialog).toContainText("Thanks — your bug report was sent.");
    await page.getByTestId("feedback-sent-close").click();
    await expect(dialog).toHaveCount(0);

    const item = await expectFeedbackItemInList(page, await db(), {
      title: ownTitle,
      scope: { kind: "user", userId: USER.id },
    });
    await expect(item).toBeVisible();
    await expect(item).toContainText("Open");
    await expect(item).toContainText("Bug report");
    const box = (await item.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    await item.click();

    await expect(page).toHaveURL(/\/feedback\/[0-9a-f-]{36}$/);
    await expect(page.getByTestId("feedback-detail-title")).toHaveText(ownTitle);
    await expect(page.getByTestId("feedback-detail-description")).toContainText(
      "score notice bounced twice",
    );
    await expect(page.getByTestId("admin-feedback-controls")).toHaveCount(0);
    await expect(page.getByTestId("github-issue-create")).toHaveCount(0);
    await expect(page.getByTestId("feedback-no-response")).toBeVisible();
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

    await page.goto(`/feedback/${foreignId}`);
    await expect(page.getByTestId("feedback-not-found")).toBeVisible();
    await expect(page.getByText("Admin-only description")).toHaveCount(0);

    const id = await feedbackIdByTitle(ownTitle);
    const patch = await page.request.patch(`/api/feedback/${id}`, {
      data: { status: "closed", response: "I am not admin" },
    });
    expect(patch.status()).toBe(403);
    const issue = await page.request.post(`/api/feedback/${id}/github-issue`, {
      data: { title: "Nope", body: "Nope", labels: [] },
    });
    expect(issue.status()).toBe(403);
  });

  test("attaches a screenshot on /feedback and shows it on the detail (#1232)", async ({
    page,
    browser,
  }) => {
    const title = tag("Feedback with screenshot");
    createdTitles.push(title);
    await page.goto("/feedback");
    await expect(page.getByTestId("feedback-page")).toBeVisible();
    await expect(page.getByTestId("feedback-loading")).toHaveCount(0);

    await page.getByTestId("new-feedback-button").click();
    const dialog = page.getByTestId("feedback-dialog");
    await expect(dialog).toBeVisible();
    await page.getByTestId("feedback-title").fill(title);
    await page.getByTestId("feedback-description").fill("The board flickered on settle.");
    await page
      .getByTestId("feedback-screenshot-input")
      .setInputFiles({ name: "board.png", mimeType: "image/png", buffer: PIXEL });
    await expect(page.getByTestId("feedback-screenshot-file")).toContainText("board.png");
    await page.getByTestId("feedback-submit").click();
    await expect(page.getByTestId("feedback-sent")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("feedback-send-error")).toHaveCount(0);
    await page.getByTestId("feedback-sent-close").click();
    await expect(dialog).toHaveCount(0);

    const id = await feedbackIdByTitle(title);
    const rows = await (await db())<{ screenshot_url: string | null }[]>`
      select screenshot_url from feedback where id = ${id}`;
    // Only the bucket path is stored; the image is served by the site (#1465).
    expect(rows[0]?.screenshot_url).toMatch(new RegExp(`^${USER.id}/\\d+\\.png$`));
    const screenshotRoute = `/api/feedback/${id}/screenshot`;

    const item = await expectFeedbackItemInList(page, await db(), {
      title,
      scope: { kind: "user", userId: USER.id },
    });
    await expect(item).toBeVisible();
    await item.click();
    const screenshot = page.getByTestId("feedback-screenshot");
    await expect(screenshot).toBeVisible();
    await expect(screenshot).toHaveAttribute("src", screenshotRoute);
    await expect
      .poll(() => screenshot.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
      .toBe(1);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    await test.info().attach("owner-detail", {
      body: await page.screenshot({ fullPage: true }),
      contentType: "image/png",
    });
    const served = await page.request.get(screenshotRoute);
    expect(served.status()).toBe(200);
    expect(served.headers()["cache-control"]).toBe("private, no-store");
    expect(served.headers()["x-content-type-options"]).toBe("nosniff");
    expect(served.headers()["content-type"]).toBe("image/png");

    // The admin sees it too; another account and a guest can't open it.
    const viewport = page.viewportSize()!;
    const adminContext = await browser.newContext({ storageState: AUTH_STATE_PATH, viewport });
    const adminPage = await adminContext.newPage();
    await adminPage.goto(`/feedback/${id}`);
    await expect
      .poll(() =>
        adminPage
          .getByTestId("feedback-screenshot")
          .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
      )
      .toBe(1);
    await test.info().attach("admin-detail", {
      body: await adminPage.screenshot({ fullPage: true }),
      contentType: "image/png",
    });
    await adminContext.close();

    const other = await browser.newContext({ storageState: AUTH_STATE_PATHS[2]! });
    const refused = await (await other.newPage()).request.get(screenshotRoute);
    expect(refused.status()).toBe(404);
    expect(await refused.json()).toEqual({ error: "not_found", message: "Feedback not found." });
    await other.close();

    // A direct upload without a session cookie is rejected (httpOnly session stays server-side).
    const guest = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const guestPage = await guest.newPage();
    const unauthorized = await guestPage.request.post("/api/feedback/screenshot", {
      multipart: { file: { name: "board.png", mimeType: "image/png", buffer: PIXEL } },
    });
    expect(unauthorized.status()).toBe(401);
    expect((await guestPage.request.get(screenshotRoute)).status()).toBe(401);
    await guest.close();
  });
});

test.describe("admin", () => {
  test("sees all, filters, replies/resolves and creates an idempotent GitHub issue", async ({
    page,
  }) => {
    const title = tag("Admin bug");
    createdTitles.push(title);
    const context = {
      version: 1,
      screen: "practice",
      capturedAt: "2026-12-21T17:35:00.000Z",
      turn: 4,
      phase: "Main",
      activePlayer: "you",
      status: "playing",
      score: { you: 3, opponent: 2, victoryScore: 8 },
      seed: 1,
      mode: "Practice vs bot",
      decks: { you: { name: "Annie Starter" }, opponent: { name: "Garen Starter" } },
      log: "Turn 4 · You\nYou: Played a spell\nBot: Passed Focus",
    };
    const id = await seedFeedback({
      userId: USER.id,
      type: "bug",
      title,
      description: "Settling happened twice after the same conquer.",
      screenshotUrl: `${USER.id}/1.png`,
      context,
    });
    // Seeded row without a stored object: the screen says so instead of a broken image.

    await page.goto("/feedback");
    await expect(page.getByTestId("feedback-loading")).toHaveCount(0);
    await expect(page.getByTestId("feedback-filters")).toBeVisible();
    await expect(page.getByTestId("feedback-author").first()).toBeVisible();
    const item = await expectFeedbackItemInList(page, await db(), {
      title,
      scope: { kind: "all" },
    });
    await expect(item).toBeVisible();
    await expect(item).toContainText("E2E Player 1");
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

    // Filter by status keeps counts and shows only matching rows.
    await page.getByTestId("feedback-filter-open").click();
    await expect(page).toHaveURL(/\/feedback\?status=open$/);
    await expect(page.getByTestId("feedback-filter-open")).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("feedback-count-open")).not.toHaveText("0");
    const openItem = await expectFeedbackItemInList(page, await db(), {
      title,
      scope: { kind: "all" },
      status: "open",
    });
    await expect(openItem).toBeVisible();

    await openItem.click();
    await expect(page.getByTestId("feedback-detail-title")).toHaveText(title);
    await expect(page.getByTestId("feedback-screenshot-unavailable")).toHaveText(
      "Screenshot unavailable right now.",
    );
    await expect(page.getByTestId("feedback-screenshot")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open full size" })).toHaveCount(0);
    await expect(page.getByTestId("feedback-context")).toContainText("Turn");
    await expect(page.getByTestId("feedback-context-turn")).toContainText("4 · Main");
    await expect(page.getByTestId("feedback-context-score")).toContainText(
      "You 3 – 2 Opponent (first to 8)",
    );
    await expect(page.getByTestId("feedback-context-log")).toContainText("Turn 4 · You");
    await expect(page.getByTestId("feedback-context-log")).toContainText("You: Played a spell");
    await expect(page.getByTestId("admin-feedback-controls")).toBeVisible();
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

    // Resolved/closed require a response.
    await page.getByTestId("admin-status-resolved").click();
    await page.getByTestId("admin-status-save").click();
    await expect(page.getByTestId("admin-response-error")).toBeVisible();
    await page.getByTestId("admin-response").fill("Fixed in build 1210.");
    await page.getByTestId("admin-status-save").click();
    await expect(page.getByTestId("admin-status-notice")).toHaveText("Status updated.");
    await expect(
      page.locator('[data-testid="feedback-status"][data-status="resolved"]').first(),
    ).toBeVisible();
    await expect(page.getByTestId("feedback-response")).toHaveText("Fixed in build 1210.");
    const resolvedFilter = await page.request.get("/api/feedback?status=resolved");
    expect(resolvedFilter.status()).toBe(200);
    const resolvedJson = (await resolvedFilter.json()) as {
      items: { id: string; status: string }[];
    };
    expect(resolvedJson.items.some((row) => row.id === id && row.status === "resolved")).toBe(true);

    // Create the GitHub issue with editable defaults (pre-filled with the snapshot/log).
    await page.getByTestId("github-issue-create").click();
    const dialog = page.getByTestId("github-issue-dialog");
    await expect(dialog).toBeVisible();
    const titleInput = page.getByTestId("github-issue-title");
    const bodyInput = page.getByTestId("github-issue-body");
    await expect(titleInput).toHaveValue(`[BUG] ${title}`);
    await expect(bodyInput).toHaveValue(/Settling happened twice/);
    await expect(bodyInput).toHaveValue(/### Match snapshot/);
    await expect(bodyInput).toHaveValue(/You: Played a spell/);
    await expect(page.getByTestId("github-issue-labels")).toHaveValue("bug");
    const issueTitle = tag("GitHub issue");
    createdTitles.push(issueTitle);
    await titleInput.fill(issueTitle);
    await page.getByTestId("github-issue-submit").click();
    await expect(dialog).toHaveCount(0);
    const link = page.getByTestId("github-issue-link");
    await expect(link).toBeVisible();
    await expect(link).toContainText(/View GitHub issue #\d+/);
    await expect(page.getByTestId("github-issue-create")).toHaveCount(0);
    const href = (await link.getAttribute("href"))!;
    const match = /\/issues\/(\d+)\/?$/.exec(href);
    expect(match, `href was ${href}`).not.toBeNull();
    const issueNumber = Number(match![1]);
    expect(issueNumber).toBeGreaterThan(0);
    expect(href).toMatch(
      new RegExp(`^https://github\\.com/${MOCK_GITHUB_REPO}/issues/${issueNumber}$`),
    );

    // Saved on the feedback row and still a link after reload (idempotent).
    await expect
      .poll(async () => {
        const rows = await (await db())<
          { github_issue_url: string | null; github_issue_number: number | null }[]
        >`
          select github_issue_url, github_issue_number from feedback where id = ${id}`;
        return rows[0];
      })
      .toEqual({ github_issue_url: href, github_issue_number: issueNumber });
    await page.reload();
    await expect(page.getByTestId("github-issue-link")).toHaveAttribute("href", href);
    await expect(page.getByTestId("github-issue-create")).toHaveCount(0);

    const again = await page.request.post(`/api/feedback/${id}/github-issue`, {
      data: { title: "Another", body: "Another body", labels: ["bug"] },
    });
    expect(again.status()).toBe(200);
    expect(await again.json()).toEqual({
      url: href,
      number: issueNumber,
      alreadyExists: true,
    });
  });
});

test.describe("bug report on the Practice board", () => {
  test("desktop and mobile buttons send the match snapshot and log to the admin detail", async ({
    page,
  }, testInfo) => {
    const title = tag("Board bug");
    createdTitles.push(title);
    await openPractice(page);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

    await openMenu(page);
    const trigger = page.getByRole("button", { name: "Report a bug" });
    await expect(trigger).toBeVisible();
    const viewport = testInfo.project.use.viewport as { width: number; height: number };
    const triggerBox = (await trigger.boundingBox())!;
    expect(triggerBox.height).toBeGreaterThanOrEqual(44);
    expect(triggerBox.width).toBeGreaterThanOrEqual(44);
    expect(triggerBox.x).toBeGreaterThanOrEqual(0);
    expect(triggerBox.y).toBeGreaterThanOrEqual(0);
    expect(triggerBox.x + triggerBox.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(triggerBox.y + triggerBox.height).toBeLessThanOrEqual(viewport.height + 1);
    await trigger.click();

    const dialog = page.getByTestId("feedback-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Report a bug");
    await expect(page.getByTestId("feedback-type-bug")).toHaveAttribute("aria-pressed", "true");
    const preview = page.getByTestId("bug-context-preview");
    await expect(preview).toContainText("Turn 1 · Main phase");
    await expect(preview).toContainText("You 0 – 0 Opponent");
    await expect(preview).toContainText("Seed 1");
    await expect(preview).toContainText(/match log/i);
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(
      await dialog.evaluate((el) => el.contains(document.activeElement)),
      "focus starts inside the dialog",
    ).toBe(true);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

    await page.getByTestId("feedback-title").fill(title);
    await page
      .getByTestId("feedback-description")
      .fill("The battlefield prompt stayed on screen after I scored.");
    await page
      .getByTestId("feedback-screenshot-input")
      .setInputFiles({ name: "board.png", mimeType: "image/png", buffer: PIXEL });
    await expect(page.getByTestId("feedback-screenshot-file")).toContainText("board.png");
    await page.getByTestId("feedback-submit").click();
    await expect(page.getByTestId("feedback-sent")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("feedback-sent-close").click();
    await expect(dialog).toHaveCount(0);

    const id = await feedbackIdByTitle(title);
    const rows = await (await db())<
      {
        context: Record<string, unknown> | null;
        user_id: string;
        screenshot_url: string | null;
      }[]
    >`select context, user_id, screenshot_url from feedback where id = ${id}`;
    expect(rows[0]?.user_id).toBe(ADMIN_ID);
    expect(rows[0]?.screenshot_url).toMatch(new RegExp(`^${ADMIN_ID}/\\d+\\.png$`));
    expect(rows[0]?.context).toMatchObject({
      version: 1,
      screen: "practice",
      turn: 1,
      phase: "Main",
      activePlayer: "you",
      seed: 1,
      score: { you: 0, opponent: 0, victoryScore: 8 },
    });

    const item = await expectFeedbackItemInList(page, await db(), {
      title,
      scope: { kind: "all" },
    });
    await expect(item).toBeVisible();
    await expect(item).toContainText("Match snapshot");
    await item.click();
    await expect(page.getByTestId("feedback-detail-title")).toHaveText(title);
    const boardScreenshot = page.getByTestId("feedback-screenshot");
    await expect(boardScreenshot).toBeVisible();
    await expect(boardScreenshot).toHaveAttribute("src", `/api/feedback/${id}/screenshot`);
    await expect
      .poll(() =>
        boardScreenshot.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
      )
      .toBe(1);
    await expect(page.getByTestId("feedback-context")).toBeVisible();
    await expect(page.getByTestId("feedback-context-turn")).toHaveText("1 · Main");
    await expect(page.getByTestId("feedback-context-active-player")).toHaveText("You");
    await expect(page.getByTestId("feedback-context-score")).toHaveText(
      "You 0 – 0 Opponent (first to 8)",
    );
    await expect(page.getByTestId("feedback-context-seed")).toHaveText("1");
    await expect(page.getByTestId("feedback-context-log")).toContainText("Turn 1");
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    await testInfo.attach("feedback-detail", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  });
});
