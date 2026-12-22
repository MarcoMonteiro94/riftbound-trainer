/**
 * E2E #1263: pontas do feedback (página fora do intervalo, envio com filtro ou
 * página ativa, alvo de 44px no Remove screenshot e foco no link da issue).
 * Usa o Postgres local/CI como feedback-1210 e limpa os próprios títulos.
 */
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import {
  AUTH_STATE_PATHS,
  E2E_EXTRA_ACCOUNTS,
  E2E_PLAYER_EMAIL,
  E2E_PLAYER_ID,
} from "./support/auth-state";
import { expectFeedbackItemInList } from "./support/feedback-list";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const DB_URL = process.env.DATABASE_URL;
const ADMIN_ID = E2E_PLAYER_ID;
const ADMIN_EMAIL = E2E_PLAYER_EMAIL;
const USER = E2E_EXTRA_ACCOUNTS[0]!;
const USER_STATE_PATH = AUTH_STATE_PATHS[1]!;

let sql: postgres.Sql | null = null;
const createdTitles: string[] = [];

function tag(prefix: string): string {
  return `${prefix} ${test.info().project.name} ${randomUUID().slice(0, 8)}`;
}

async function db(): Promise<postgres.Sql> {
  if (sql === null) sql = postgres(DB_URL!, { max: 1, onnotice: () => {} });
  return sql;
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
  readonly type?: "bug" | "feedback";
  readonly title: string;
  readonly description?: string;
}): Promise<string> {
  const conn = await db();
  const id = randomUUID();
  await conn`
    insert into feedback (id, user_id, type, title, description)
    values (
      ${id}, ${input.userId}, ${input.type ?? "feedback"}, ${input.title},
      ${input.description ?? "Seeded for the #1263 E2E."}
    )`;
  return id;
}

async function seedMany(userId: string, prefix: string, count: number): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    const title = `${prefix} ${index}`;
    createdTitles.push(title);
    await seedFeedback({ userId, title });
  }
}

async function openFeedbackDialog(page: Page, title: string) {
  await page.getByTestId("new-feedback-button").click();
  const dialog = page.getByTestId("feedback-dialog");
  await expect(dialog).toBeVisible();
  await page.getByTestId("feedback-title").fill(title);
  await page.getByTestId("feedback-description").fill("Sent from a filtered or paged list.");
  createdTitles.push(title);
  await page.getByTestId("feedback-submit").click();
  await expect(page.getByTestId("feedback-sent")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("feedback-sent-close").click();
  await expect(dialog).toHaveCount(0);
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

  test("an out-of-range page lands on the last valid page (#1263)", async ({ page }) => {
    const prefix = tag("Out of range");
    await seedMany(USER.id, prefix, 21);
    await page.goto("/feedback");
    await expect(page.getByTestId("feedback-loading")).toHaveCount(0);
    const response = await page.request.get("/api/feedback?page=99");
    expect(response.status()).toBe(200);
    const body = (await response.json()) as {
      page: number;
      total: number;
      totalPages: number;
      items: { id: string; title: string }[];
    };
    expect(body.total).toBeGreaterThanOrEqual(21);
    expect(body.totalPages).toBeGreaterThanOrEqual(2);
    expect(body.page).toBe(body.totalPages);
    expect(body.items.length).toBeGreaterThan(0);

    await page.goto("/feedback?page=99");
    await expect(page).toHaveURL(/\/feedback\?page=\d+$/);
    await expect(page.getByTestId("feedback-loading")).toHaveCount(0);
    // URL and pagination come from the same response, so they still agree if
    // another test inserted rows while page 99 was clamped (#1325).
    const lastPage = Number(new URL(page.url()).searchParams.get("page"));
    expect(lastPage).toBeGreaterThanOrEqual(2);
    await expect(page.getByTestId("feedback-item").first()).toBeVisible();
    await expect(page.getByTestId("feedback-empty")).toHaveCount(0);
    await expect(page.getByTestId("feedback-pagination")).toContainText(
      `Page ${lastPage} of ${lastPage}`,
    );
  });

  test("submitting on a closed filter or page 2 shows the new item below (#1263)", async ({
    page,
  }) => {
    const prefix = tag("Paged seed");
    await seedMany(USER.id, prefix, 21);

    const closedTitle = tag("New from closed filter");
    await page.goto("/feedback?status=closed");
    await expect(page.getByTestId("feedback-loading")).toHaveCount(0);
    await openFeedbackDialog(page, closedTitle);
    await expect(page).toHaveURL(/\/feedback$/);
    await expect(page.getByTestId("feedback-sent-notice")).toContainText("It is listed below.");
    const closedItem = await expectFeedbackItemInList(page, await db(), {
      title: closedTitle,
      scope: { kind: "user", userId: USER.id },
    });
    await expect(closedItem).toBeVisible();

    const pagedTitle = tag("New from page two");
    await page.goto("/feedback?page=2");
    await expect(page.getByTestId("feedback-loading")).toHaveCount(0);
    await expect(page.getByTestId("feedback-pagination")).toContainText("Page 2 of");
    await openFeedbackDialog(page, pagedTitle);
    await expect(page).toHaveURL(/\/feedback$/);
    await expect(page.getByTestId("feedback-sent-notice")).toContainText("It is listed below.");
    const pagedItem = await expectFeedbackItemInList(page, await db(), {
      title: pagedTitle,
      scope: { kind: "user", userId: USER.id },
    });
    await expect(pagedItem).toBeVisible();
  });
});

test.describe("screenshot remove target and admin issue focus", () => {
  test("Remove screenshot is at least 44px at 390x844 and 360x740 (#1263)", async ({ page }) => {
    for (const viewport of [
      { name: "390x844", width: 390, height: 844 },
      { name: "360x740", width: 360, height: 740 },
    ] as const) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/feedback");
      await expect(page.getByTestId("feedback-loading")).toHaveCount(0);
      await page.getByTestId("new-feedback-button").click();
      const dialog = page.getByTestId("feedback-dialog");
      await expect(dialog).toBeVisible();
      await page
        .getByTestId("feedback-screenshot-input")
        .setInputFiles({ name: "board.png", mimeType: "image/png", buffer: PIXEL });
      await expect(page.getByTestId("feedback-screenshot-file")).toContainText("board.png");
      const remove = page.getByRole("button", { name: "Remove screenshot" });
      await expect(remove, `${viewport.name}: remove button`).toBeVisible();
      const box = (await remove.boundingBox())!;
      expect(box.width, `${viewport.name}: remove width`).toBeGreaterThanOrEqual(44);
      expect(box.height, `${viewport.name}: remove height`).toBeGreaterThanOrEqual(44);
      const hit = await page.evaluate(
        ({ x, y }) => {
          const element = document.elementFromPoint(x, y);
          return element?.closest('button[aria-label="Remove screenshot"]') !== null;
        },
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      );
      expect(hit, `${viewport.name}: remove is tappable`).toBe(true);
      await page.getByTestId("feedback-cancel").click();
      await expect(dialog).toHaveCount(0);
    }
  });

  test("creating a GitHub issue moves focus to the new link (#1263)", async ({ page }) => {
    const title = tag("Admin focus issue");
    createdTitles.push(title);
    const id = await seedFeedback({
      userId: USER.id,
      type: "bug",
      title,
      description: "The create-issue dialog should hand focus to the new link.",
    });
    await page.goto(`/feedback/${id}`);
    await expect(page.getByTestId("feedback-detail-title")).toHaveText(title);
    await page.getByTestId("github-issue-create").click();
    const dialog = page.getByTestId("github-issue-dialog");
    await expect(dialog).toBeVisible();
    await page.getByTestId("github-issue-submit").click();
    await expect(dialog).toHaveCount(0);
    const link = page.getByTestId("github-issue-link");
    await expect(link).toBeVisible();
    await expect(link).toBeFocused();
    expect(await link.getAttribute("href")).toMatch(/\/issues\/\d+$/);
    await expect(page.getByTestId("github-issue-notice")).toContainText("Created GitHub issue #");
  });
});
