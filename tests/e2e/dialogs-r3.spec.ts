import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { E2E_PLAYER_EMAIL, E2E_PLAYER_ID } from "./support/auth-state";
import { openMenu, waitForBoard } from "./helpers";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const DB_URL = process.env.DATABASE_URL;
test.use({ trace: "retain-on-failure" });

const VIEWPORTS = [
  { name: "1440x900", width: 1440, height: 900, project: "desktop" },
  { name: "390x844", width: 390, height: 844, project: "mobile" },
  { name: "360x740", width: 360, height: 740, project: "mobile" },
  { name: "844x390", width: 844, height: 390, project: "mobile" },
] as const;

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
  readonly type: "bug" | "feedback";
  readonly title: string;
  readonly description: string;
}): Promise<string> {
  const conn = await db();
  const id = randomUUID();
  await conn`
    insert into feedback (id, user_id, type, title, description)
    values (${id}, ${input.userId}, ${input.type}, ${input.title}, ${input.description})`;
  return id;
}

function viewportsFor(testInfo: { project: { name: string } }) {
  const phone = testInfo.project.name === "mobile";
  return VIEWPORTS.filter((entry) => (entry.project === "mobile") === phone);
}

async function openPractice(page: Page) {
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

async function focusIsInsideDialog(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const active = document.activeElement;
    return dialog !== null && active !== null && dialog.contains(active);
  });
}

async function expectFocusOn(page: Page, testId: string) {
  const target = page.getByTestId(testId);
  await expect(target).toBeFocused();
  const state = await page.evaluate((id) => {
    const element = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (element === null) return null;
    const rect = element.getBoundingClientRect();
    return {
      active: document.activeElement === element,
      inert: element.closest("[inert]") !== null,
      visible: rect.width > 0 && rect.height > 0,
    };
  }, testId);
  expect(state, `${testId} is focused and visible`).toEqual({
    active: true,
    inert: false,
    visible: true,
  });
}

async function swipeUpOnBackdrop(page: Page, x: number, fromY: number) {
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y: fromY }],
  });
  for (let step = 1; step <= 5; step += 1) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: fromY - step * 40 }],
    });
    await page.waitForTimeout(16);
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await client.detach();
}

async function modalScrollState(page: Page) {
  return page.evaluate(() => {
    const html = document.documentElement;
    const body = document.body;
    return {
      htmlOverflow: getComputedStyle(html).overflow,
      bodyOverflow: getComputedStyle(body).overflow,
      bodyPosition: getComputedStyle(body).position,
      bodyTop: body.style.top,
      scrollY: window.scrollY,
    };
  });
}

async function restoredScrollState(page: Page) {
  return page.evaluate(() => ({
    htmlOverflow: document.documentElement.style.overflow,
    bodyOverflow: document.body.style.overflow,
    bodyPosition: document.body.style.position,
    bodyTop: document.body.style.top,
  }));
}

async function scrollDialogBodyForTest(page: Page, dialogTestId: string, submitTestId: string) {
  const body = page.locator(`[data-testid="${dialogTestId}"] [data-feedback-body]`);
  const scrollable = await body.evaluate(
    (element) => element.scrollHeight > element.clientHeight + 1,
  );
  if (scrollable) {
    const box = (await body.boundingBox())!;
    // The body's padding is the scroll container itself (not an inner textarea).
    await page.mouse.move(box.x + 4, box.y + box.height / 2);
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(80);
    expect(await body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await body.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
  }
  await expect(page.getByTestId(submitTestId)).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
}

test.skip(DB_URL === undefined, "dialog E2E needs DATABASE_URL (local/CI Postgres).");

test.beforeAll(async () => {
  if (DB_URL === undefined) return;
  await seedAuthUser(E2E_PLAYER_ID, E2E_PLAYER_EMAIL, "Player One");
});

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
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

test("board Report a bug returns focus to a visible control in all viewports (#1235)", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const runId = randomUUID().slice(0, 8);
  const views = viewportsFor(testInfo);
  const first = views[0]!;
  await page.setViewportSize({ width: first.width, height: first.height });
  await openPractice(page);

  for (const viewport of views) {
    const name = `${viewport.name}`;
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.waitForTimeout(120);
    await waitForBoard(page);
    const expected =
      viewport.width >= 900
        ? "bug-report-panel-button"
        : viewport.height <= 500
          ? "bug-report-rail-button"
          : "match-menu-toggle";

    const openDialog = async () => {
      if (viewport.width < 900 && viewport.height > 500) await openMenu(page);
      const trigger =
        viewport.width >= 900
          ? page.getByTestId("bug-report-panel-button")
          : viewport.height <= 500
            ? page.getByTestId("bug-report-rail-button")
            : page.getByTestId("bug-report-button");
      await expect(trigger, `${name}: report trigger`).toBeVisible();
      await trigger.click();
      const dialog = page.getByTestId("feedback-dialog");
      await expect(dialog, `${name}: dialog opens`).toBeVisible();
      return dialog;
    };

    let dialog = await openDialog();
    await expect(
      page.getByTestId("feedback-title"),
      `${name}: focus starts in dialog`,
    ).toBeFocused();
    const background = await page.evaluate(() => {
      const header = document.querySelector<HTMLElement>('[data-testid="match-header"]');
      const hand = document.querySelector<HTMLElement>('[data-area="hand"]');
      const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
      return {
        headerInert: header?.closest("[inert]") !== null,
        headerHidden: header?.closest('[aria-hidden="true"]') !== null,
        handInert: hand?.closest("[inert]") !== null,
        focusInside:
          dialog !== null &&
          document.activeElement !== null &&
          dialog.contains(document.activeElement),
      };
    });
    expect(background, `${name}: background inert and focus trapped inside`).toEqual({
      headerInert: true,
      headerHidden: true,
      handInert: true,
      focusInside: true,
    });
    const locked = await modalScrollState(page);
    expect(locked.htmlOverflow, `${name}: html scroll locked`).toBe("hidden");
    expect(locked.bodyOverflow, `${name}: body scroll locked`).toBe("hidden");
    expect(locked.bodyPosition, `${name}: body fixed`).toBe("fixed");
    expect(locked.scrollY, `${name}: document scroll offset locked`).toBe(0);

    for (let i = 0; i < 10; i += 1) {
      await page.keyboard.press(i === 9 ? "Shift+Tab" : "Tab");
      expect(await focusIsInsideDialog(page), `${name}: Tab stays inside dialog`).toBe(true);
    }

    // Backdrop wheel must not move the board behind the dialog (#1237).
    await page.mouse.move(2, 2);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(80);
    expect(await page.evaluate(() => window.scrollY), `${name}: backdrop wheel`).toBe(0);

    await page.keyboard.press("Escape");
    await expect(dialog, `${name}: Escape closes`).toHaveCount(0);
    await expectFocusOn(page, expected);

    dialog = await openDialog();
    await page.getByTestId("feedback-cancel").click();
    await expect(dialog, `${name}: Cancel closes`).toHaveCount(0);
    await expectFocusOn(page, expected);

    dialog = await openDialog();
    await page.mouse.click(2, 2);
    await expect(dialog, `${name}: backdrop closes`).toHaveCount(0);
    await expectFocusOn(page, expected);

    dialog = await openDialog();
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await expect(dialog, `${name}: Close X closes`).toHaveCount(0);
    await expectFocusOn(page, expected);

    dialog = await openDialog();
    const title = `Board dialog focus ${runId} ${name}`;
    createdTitles.push(title);
    await page.getByTestId("feedback-title").fill(title);
    await page
      .getByTestId("feedback-description")
      .fill("The report dialog lost focus when it closed.");
    await page.getByTestId("feedback-submit").click();
    await expect(page.getByTestId("feedback-sent"), `${name}: success view`).toBeVisible({
      timeout: 15_000,
    });
    await page.getByTestId("feedback-sent-close").click();
    await expect(dialog, `${name}: success Close closes`).toHaveCount(0);
    await expectFocusOn(page, expected);
  }
});

test("deck leave and delete confirmations trap focus, isolate the editor and restore focus (#1236)", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const runId = randomUUID().slice(0, 8);

  for (const viewport of viewportsFor(testInfo)) {
    const name = `${viewport.name}`;
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/decks/new");
    await expect(page.getByTestId("deck-editor"), `${name}: editor`).toBeVisible();
    const deckName = `Dialog draft ${runId} ${name}`;
    await page.getByLabel("Deck name").fill(deckName);
    await expect(page.getByTestId("unsaved-indicator")).toHaveText("Unsaved changes");
    const opener = page
      .getByRole("link", { name: "Cards", exact: true })
      .filter({ visible: true })
      .first();
    await expect(opener, `${name}: nav link`).toBeVisible();
    await opener.focus();
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "Confirm leave deck" });
    await expect(dialog, `${name}: leave dialog`).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog).toContainText("Discard unsaved changes?");
    const stay = dialog.getByRole("button", { name: "Stay" });
    const leave = dialog.getByRole("button", { name: "Leave page" });
    await expect(stay).toBeFocused();
    const inert = await page.evaluate(() => {
      const input = document.querySelector<HTMLElement>('input[placeholder="Name your deck"]');
      return {
        inputInert: input?.closest("[inert]") !== null,
        inputHidden: input?.closest('[aria-hidden="true"]') !== null,
      };
    });
    expect(inert, `${name}: editor inert behind confirmation`).toEqual({
      inputInert: true,
      inputHidden: true,
    });

    await leave.focus();
    await page.keyboard.press("Tab");
    await expect(stay, `${name}: Tab wraps to Stay`).toBeFocused();
    await stay.focus();
    await page.keyboard.press("Shift+Tab");
    await expect(leave, `${name}: Shift+Tab wraps to Leave page`).toBeFocused();
    for (let i = 0; i < 4; i += 1) {
      await page.keyboard.press("Tab");
      expect(await focusIsInsideDialog(page), `${name}: focus stays trapped`).toBe(true);
    }

    await page.keyboard.press("Escape");
    await expect(dialog, `${name}: Escape closes`).toHaveCount(0);
    await expect(opener, `${name}: focus returns to opener`).toBeFocused();
    await expect(page, `${name}: stay on editor`).toHaveURL(/\/decks\/new$/);
    await expect(page.getByLabel("Deck name")).toHaveValue(deckName);
    const restored = await page.evaluate(
      () =>
        document
          .querySelector<HTMLElement>('input[placeholder="Name your deck"]')
          ?.closest("[inert]") === null,
    );
    expect(restored, `${name}: background inert restored`).toBe(true);

    await opener.focus();
    await opener.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(dialog, `${name}: backdrop closes`).toHaveCount(0);
    await expect(opener, `${name}: focus after backdrop`).toBeFocused();

    await opener.focus();
    await opener.click();
    await stay.click();
    await expect(dialog, `${name}: Stay closes`).toHaveCount(0);
    await expect(opener, `${name}: focus after Stay`).toBeFocused();
    await expect(page.getByLabel("Deck name")).toHaveValue(deckName);

    await opener.focus();
    await opener.click();
    await leave.click();
    await expect(page, `${name}: Leave page navigates`).toHaveURL(/\/cards$/);
  }

  for (const viewport of viewportsFor(testInfo)) {
    const name = `${viewport.name} delete`;
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/decks/new");
    const deckName = `Delete dialog ${runId} ${name}`;
    await page.getByTestId("legend-select").selectOption({ index: 1 });
    await page.getByTestId("champion-select").selectOption({ index: 1 });
    await page.getByLabel("Deck name").fill(deckName);
    await page.getByRole("button", { name: "Save deck" }).click();
    await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);
    const deleteButton = page.getByRole("button", { name: "Delete deck" });
    await expect(deleteButton, `${name}: delete trigger`).toBeVisible();
    await deleteButton.focus();
    await deleteButton.click();
    const dialog = page.getByRole("dialog", { name: "Confirm deletion" });
    await expect(dialog, `${name}: delete dialog`).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog).toContainText("Delete this deck for good?");
    const cancel = dialog.getByRole("button", { name: "Cancel" });
    const confirm = dialog.getByRole("button", { name: "Confirm delete" });
    await expect(cancel, `${name}: safe action focused`).toBeFocused();
    const inputInert = await page.evaluate(() => {
      const input = document.querySelector<HTMLElement>('input[placeholder="Name your deck"]');
      return input?.closest("[inert]") !== null && input?.closest('[aria-hidden="true"]') !== null;
    });
    expect(inputInert, `${name}: editor inert`).toBe(true);
    await confirm.focus();
    await page.keyboard.press("Tab");
    await expect(cancel, `${name}: Tab wraps to Cancel`).toBeFocused();
    await cancel.focus();
    await page.keyboard.press("Shift+Tab");
    await expect(confirm, `${name}: Shift+Tab wraps to Confirm delete`).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog, `${name}: delete Escape closes`).toHaveCount(0);
    await expect(deleteButton, `${name}: delete focus returns`).toBeFocused();
    await deleteButton.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(dialog, `${name}: delete backdrop closes`).toHaveCount(0);
    await expect(deleteButton, `${name}: delete focus after backdrop`).toBeFocused();
    await deleteButton.click();
    await expect(dialog).toBeVisible();
    await confirm.click();
    await expect(page, `${name}: deletion navigates`).toHaveURL(/\/decks$/);
    await expect(page.getByTestId("deck-row").filter({ hasText: deckName })).toHaveCount(0);
  }
});

test("FeedbackModal locks document scroll on a long /feedback list (#1237)", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const runId = randomUUID().slice(0, 8);
  for (let index = 0; index < 25; index += 1) {
    const title = `Scroll list ${runId} ${index}`;
    createdTitles.push(title);
    await seedFeedback({
      userId: E2E_PLAYER_ID,
      type: "feedback",
      title,
      description: "The page should stay behind the modal scrim.",
    });
  }

  for (const viewport of viewportsFor(testInfo)) {
    const name = viewport.name;
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/feedback");
    await expect(page.getByTestId("feedback-loading")).toHaveCount(0);
    await expect(page.getByTestId("feedback-item").first()).toBeVisible();
    expect(await page.getByTestId("feedback-item").count()).toBeGreaterThanOrEqual(20);
    await page.evaluate(() => window.scrollTo(0, 300));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(250);
    const startY = await page.evaluate(() => window.scrollY);

    await page
      .getByTestId("new-feedback-button")
      .evaluate((element) => (element as HTMLButtonElement).click());
    const dialog = page.getByTestId("feedback-dialog");
    await expect(dialog, `${name}: dialog opens`).toBeVisible();

    const locked = await modalScrollState(page);
    expect(locked.htmlOverflow, `${name}: html overflow locked`).toBe("hidden");
    expect(locked.bodyOverflow, `${name}: body overflow locked`).toBe("hidden");
    expect(locked.bodyPosition, `${name}: body fixed`).toBe("fixed");
    expect(Math.abs(Number.parseFloat(locked.bodyTop))).toBe(Math.round(startY));
    expect(locked.scrollY, `${name}: document scroll offset locked`).toBe(0);
    const pageInert = await page.evaluate(
      () => document.querySelector('[data-testid="feedback-page"]')?.closest("[inert]") !== null,
    );
    expect(pageInert, `${name}: list inert behind dialog`).toBe(true);

    await page.mouse.move(2, 2);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(80);
    expect(await page.evaluate(() => window.scrollY), `${name}: wheel on backdrop`).toBe(0);
    await page.evaluate(() => window.scrollTo(0, 600));
    expect(await page.evaluate(() => window.scrollY), `${name}: programmatic scroll`).toBe(0);
    const hasTouch = await page.evaluate(
      () => "ontouchstart" in window || navigator.maxTouchPoints > 0,
    );
    if (hasTouch) {
      await swipeUpOnBackdrop(page, 2, Math.round(viewport.height / 2));
      await expect(dialog, `${name}: backdrop swipe keeps dialog open`).toBeVisible();
      expect(await page.evaluate(() => window.scrollY), `${name}: swipe on backdrop`).toBe(0);
    }

    await scrollDialogBodyForTest(page, "feedback-dialog", "feedback-submit");
    await page.getByTestId("feedback-cancel").click();
    await expect(dialog, `${name}: dialog closes`).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => window.scrollY), `${name}: scroll restored on close`)
      .toBe(startY);
    expect(await restoredScrollState(page), `${name}: scroll lock styles restored`).toEqual({
      htmlOverflow: "",
      bodyOverflow: "",
      bodyPosition: "",
      bodyTop: "",
    });
  }
});

test("admin GitHub issue dialog locks document scroll and keeps the list position (#1237)", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const title = tag("Long feedback detail");
  createdTitles.push(title);
  const description = Array.from(
    { length: 80 },
    (_, index) => `Line ${index + 1}: the detail is long enough to scroll on any viewport.`,
  ).join("\n");
  const id = await seedFeedback({
    userId: E2E_PLAYER_ID,
    type: "bug",
    title,
    description,
  });

  for (const viewport of viewportsFor(testInfo)) {
    const name = viewport.name;
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto(`/feedback/${id}`);
    await expect(page.getByTestId("feedback-detail-title"), `${name}: detail`).toHaveText(title);
    const height = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    expect(height.scrollHeight, `${name}: page is tall enough`).toBeGreaterThan(
      height.innerHeight + 400,
    );
    await page.evaluate(() => window.scrollTo(0, 300));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(250);
    const startY = await page.evaluate(() => window.scrollY);

    const trigger = page.getByTestId("github-issue-create");
    await expect(trigger, `${name}: issue trigger`).toBeVisible();
    await trigger.evaluate((element) => {
      const button = element as HTMLButtonElement;
      button.focus({ preventScroll: true });
      button.click();
    });
    const dialog = page.getByTestId("github-issue-dialog");
    await expect(dialog, `${name}: issue dialog opens`).toBeVisible();

    const locked = await modalScrollState(page);
    expect(locked.htmlOverflow, `${name}: html overflow locked`).toBe("hidden");
    expect(locked.bodyOverflow, `${name}: body overflow locked`).toBe("hidden");
    expect(locked.bodyPosition, `${name}: body fixed`).toBe("fixed");
    expect(Math.abs(Number.parseFloat(locked.bodyTop))).toBe(Math.round(startY));
    expect(locked.scrollY, `${name}: document scroll offset locked`).toBe(0);

    await page.mouse.move(2, 2);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(80);
    expect(await page.evaluate(() => window.scrollY), `${name}: wheel on backdrop`).toBe(0);
    await page.evaluate(() => window.scrollTo(0, 600));
    expect(await page.evaluate(() => window.scrollY), `${name}: programmatic scroll`).toBe(0);

    await scrollDialogBodyForTest(page, "github-issue-dialog", "github-issue-submit");
    await page.getByTestId("github-issue-cancel").click();
    await expect(dialog, `${name}: issue dialog closes`).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => window.scrollY), `${name}: scroll restored on close`)
      .toBe(startY);
    expect(await restoredScrollState(page), `${name}: scroll lock styles restored`).toEqual({
      htmlOverflow: "",
      bodyOverflow: "",
      bodyPosition: "",
      bodyTop: "",
    });
  }
});
