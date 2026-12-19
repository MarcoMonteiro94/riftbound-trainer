import { expect, test, type Page } from "@playwright/test";

// #755/#977: 14 objects in the Base (Gears, a Unit, Recruit tokens) with a rune pick open
// ("Ready Two": ready up to 2 of 6 exhausted runes). Every Base object stays separate and
// readable (no "×N" pile), the row wraps in the wide band, every rune stays clickable and the
// page never scrolls.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const TABLE = '[data-testid="match-table"]';

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
] as const;

type Box = { x: number; y: number; width: number; height: number };
function overlap(a: Box, b: Box, gap = 0) {
  return (
    a.x < b.x + b.width + gap &&
    b.x < a.x + a.width + gap &&
    a.y < b.y + b.height + gap &&
    b.y < a.y + a.height + gap
  );
}

async function expectNoScroll(page: Page, at: string) {
  const scroll = await page.evaluate(() => ({
    sh: document.documentElement.scrollHeight,
    sw: document.documentElement.scrollWidth,
    ih: innerHeight,
    iw: innerWidth,
  }));
  expect(scroll.sh, `${at}: no vertical scroll`).toBeLessThanOrEqual(scroll.ih);
  expect(scroll.sw, `${at}: no horizontal scroll`).toBeLessThanOrEqual(scroll.iw);
}

test("a Base with 14 objects keeps every copy separate and every rune tappable", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  test.setTimeout(120_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const at = `${viewport.width}x${viewport.height}`;
    await page.goto("/practice?scenario=base-crowd-755");
    await expect(page.locator(TABLE)).toBeVisible();
    const counter = page.getByTestId("decision").getByTestId("objects-counter");
    await expect(counter, at).toHaveText("0 of up to 2 chosen");

    // The runes: all 6 take a plain click, each strip is a finger wide.
    const picks = page.locator(TABLE).getByRole("button", { name: /^Choose a-rune/ });
    await expect(picks, at).toHaveCount(6);
    for (const pick of await picks.all()) await pick.click({ trial: true, timeout: 2_000 });
    const strips = await page
      .locator(`${TABLE} [data-spread] li[data-rune-id]`)
      .evaluateAll((els) =>
        els.map((el) => parseFloat((el as HTMLElement).style.getPropertyValue("--rune-visible"))),
      );
    expect(strips.length, at).toBe(6);
    for (const strip of strips) expect(strip, at).toBeGreaterThanOrEqual(40);
    await expectNoScroll(page, at);

    await picks.first().click();
    await picks.last().click();
    await expect(counter, at).toHaveText("2 of up to 2 chosen");
    await page.getByTestId("decision").getByRole("button", { name: "Confirm" }).click();
    await expect(page.locator("[data-pick]"), at).toHaveCount(0);

    // The Base: all 14 objects keep their own slot; no copy is hidden behind a "×N" pile.
    const base = page.locator(`${TABLE} [aria-label="Your Base"]`);
    const objects = base.locator("li");
    expect(await objects.count(), at).toBe(14);
    await expect(base.locator("ul"), `${at}: wide rows`).toHaveAttribute("data-wide", "rows");
    await expect(base.locator("[data-unit-stack]"), `${at}: no ×N piles`).toHaveCount(0);
    await expect(base.locator("li[data-stacked]"), `${at}: no stacked slot`).toHaveCount(0);
    const boxes: Box[] = [];
    for (const slot of await objects.all()) {
      await expect(slot, at).toBeVisible();
      const box = await slot.boundingBox();
      if (box) boxes.push(box);
    }
    expect(boxes.length, at).toBe(14);
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++)
        expect(overlap(boxes[i]!, boxes[j]!), `${at}: base slots ${i} and ${j} apart`).toBe(false);
    await expectNoScroll(page, at);
  }
});
