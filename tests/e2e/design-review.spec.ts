import { expect, test } from "@playwright/test";
import { formatDeckText, STARTER_DECKS } from "../../src/lib/sim/cards";

const annie = STARTER_DECKS[0]!;
const isPhone = (page: { viewportSize(): { width: number } | null }) =>
  (page.viewportSize()?.width ?? 1440) < 720;

test("import: on phones the preview status shows in the first screen", async ({ page }) => {
  test.skip(!isPhone(page), "phone composition only");
  await page.goto("/decks/import");
  await page.getByTestId("import-text").fill(formatDeckText(annie));
  const status = page.getByTestId("import-status");
  await expect(status).toHaveText("Legal deck");
  const box = await status.boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  const area = await page.getByTestId("import-text").boundingBox();
  expect(area!.height).toBeLessThanOrEqual(200);
});

test("import: the feedback line under Save reserves its height", async ({ page }) => {
  await page.goto("/decks/import");
  await page.getByTestId("import-text").fill(formatDeckText(annie));
  const feedback = page.getByTestId("import-error");
  const before = await feedback.boundingBox();
  expect(before!.height).toBeGreaterThanOrEqual(18);
});

test("export: the status line keeps its height when Copied appears", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "clipboard permissions are Chromium-only");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/decks/import");
  await page.getByTestId("import-text").fill(formatDeckText(annie));
  await page
    .getByLabel("Deck name")
    .fill(`Design ${Date.now()}-${Math.floor(Math.random() * 1e6)}`);
  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);

  const group = page.getByRole("group", { name: "Export" });
  await group.scrollIntoViewIfNeeded();
  const before = await group.boundingBox();
  await page.getByRole("button", { name: "Copy list" }).click();
  await expect(page.getByTestId("export-status")).toHaveText("List copied.");
  const after = await group.boundingBox();
  expect(after!.height).toBe(before!.height);
});

test("cards: the phone Filters toggle shows a chevron that turns when open", async ({ page }) => {
  test.skip(!isPhone(page), "phone composition only");
  await page.goto("/cards");
  const toggle = page.getByRole("button", { name: /^Filters/ });
  const chevron = () =>
    toggle.evaluate((el) => {
      const style = getComputedStyle(el, "::after");
      return { content: style.content, transform: style.transform };
    });
  const closed = await chevron();
  expect(closed.content).toBe('""');
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect.poll(async () => (await chevron()).transform).not.toBe(closed.transform);
});
