import { expect, test, type Locator, type Page } from "@playwright/test";
import { loadDeck } from "../../scripts/play/driver";

// #889: on portrait phones the toggles in the bot status used to overlap and spill out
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

  test(`bot status toggle fits inside the strip at ${size}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "phone layout");
    await page.setViewportSize(viewport);
    await startAzirMatch(page);

    const strip = await box(status(page));
    const spans = status(page).locator("label > span");
    await expect(spans).toHaveCount(1);
    const only = await box(spans.first());
    expect(inside(only, strip), `${size}: Skip animation inside the strip`).toBe(true);
    const fontSize = await spans
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(fontSize, `${size}: caption size, not 9px`).toBeGreaterThanOrEqual(11);

    const scroll = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    }));
    expect(scroll.width, `${size}: no horizontal scroll`).toBeLessThanOrEqual(scroll.innerWidth);
    expect(scroll.height, `${size}: no vertical scroll`).toBeLessThanOrEqual(scroll.innerHeight);

    // Clicking the text of the label toggles its checkbox, and it survives a reload.
    // Auto resolve moved to Setup (#1296).
    const skip = page.getByTestId("bot-speed-toggle");
    await expect(skip).not.toBeChecked();
    await spans.first().click();
    await expect(skip).toBeChecked();

    await page.reload();
    await expect(status(page)).toBeVisible();
    await expect(skip).toBeChecked();
  });
}
