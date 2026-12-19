import { expect, test, type Locator, type Page } from "@playwright/test";
import { loadDeck } from "../../scripts/play/driver";

// #889: on portrait phones the two toggles in the bot status used to overlap and spill out
// of the strip: a 9px label with no width bound put the first text over the second
// checkbox. They now stack in their own column with the caption size; the bot's last action
// stays on the left of the strip.
const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
] as const;

type Box = { x: number; y: number; width: number; height: number };

const status = (page: Page) => page.getByTestId("bot-status");

async function box(locator: Locator): Promise<Box> {
  const found = await locator.boundingBox();
  expect(found, "a bounding box").not.toBeNull();
  return found!;
}

function inside(inner: Box, outer: Box): boolean {
  return (
    inner.x >= outer.x - 0.5 &&
    inner.y >= outer.y - 0.5 &&
    inner.x + inner.width <= outer.x + outer.width + 0.5 &&
    inner.y + inner.height <= outer.y + outer.height + 0.5
  );
}

function intersects(a: Box, b: Box): boolean {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0.5 && height > 0.5;
}

async function startAzirMatch(page: Page): Promise<void> {
  const deck = loadDeck("azir");
  await page.addInitScript((list) => {
    window.localStorage.setItem(
      "riftbound.localDecks",
      JSON.stringify([{ id: "local-verify", name: "Azir", list, updatedAt: 1, isLegal: true }]),
    );
  }, deck);
  await page.goto("/practice?seed=1&vs=bot&p1=local-verify&first=p1&setup=auto&level=facil");
  await page.getByRole("button", { name: "Keep hand" }).click();
  const start = page.getByRole("button", { name: "Start game" });
  const turn = page.locator("header").getByText(/^Turn \d/);
  await expect(start.or(turn)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(turn).toBeVisible();
  await expect(status(page)).toBeVisible();
}

for (const viewport of VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`;

  test(`bot status toggles fit inside the strip at ${size}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "phone layout");
    await page.setViewportSize(viewport);
    await startAzirMatch(page);

    const strip = await box(status(page));
    const spans = status(page).locator("label > span");
    await expect(spans).toHaveCount(2);
    const [first, second] = [await box(spans.nth(0)), await box(spans.nth(1))];

    expect(intersects(first, second), `${size}: the two toggle texts overlap`).toBe(false);
    expect(inside(first, strip), `${size}: Resolve triggers automatically inside the strip`).toBe(
      true,
    );
    expect(inside(second, strip), `${size}: Skip animation inside the strip`).toBe(true);
    for (const span of [spans.nth(0), spans.nth(1)]) {
      const fontSize = await span.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(fontSize, `${size}: caption size, not 9px`).toBeGreaterThanOrEqual(11);
    }

    const scroll = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    }));
    expect(scroll.width, `${size}: no horizontal scroll`).toBeLessThanOrEqual(scroll.innerWidth);
    expect(scroll.height, `${size}: no vertical scroll`).toBeLessThanOrEqual(scroll.innerHeight);

    // Clicking the text of each label toggles its checkbox, and both survive a reload.
    const auto = page.getByTestId("auto-resolve-toggle");
    const skip = page.getByTestId("bot-speed-toggle");
    await expect(auto).toBeChecked();
    await expect(skip).not.toBeChecked();
    await status(page)
      .locator("label")
      .filter({ hasText: "Resolve triggers automatically" })
      .locator("span")
      .click();
    await expect(auto).not.toBeChecked();
    await status(page)
      .locator("label")
      .filter({ hasText: "Skip animation" })
      .locator("span")
      .click();
    await expect(skip).toBeChecked();

    await page.reload();
    await expect(status(page)).toBeVisible();
    await expect(auto).not.toBeChecked();
    await expect(skip).toBeChecked();
  });
}
