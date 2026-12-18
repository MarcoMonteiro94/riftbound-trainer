import { expect, test, type Page } from "@playwright/test";

// #755: 14 objects in the Base (Gears, a Unit, Recruit tokens) with a rune pick open ("Ready Two":
// ready up to 2 of 6 exhausted runes). Identical Base objects pile under a "×N" counter, every
// rune stays clickable on the table, and the page never scrolls.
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

test("a Base with 14 objects groups the identical ones and keeps every rune tappable", async ({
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

    // The Base: 14 objects in fewer piles, each pile with its counter.
    const base = page.locator(`${TABLE} [aria-label="Your Base"]`);
    const objects = base.locator("li");
    expect(await objects.count(), at).toBeGreaterThanOrEqual(10);
    const counters = base.locator("[data-unit-stack]");
    expect(await counters.count(), at).toBeGreaterThanOrEqual(2);
    const sizes = (await counters.allTextContents()).map((t) => Number(t.replace("×", "")));
    for (const size of sizes) expect(size, at).toBeGreaterThanOrEqual(2);
    // #759: the piles sit side by side, each clear of the next (no touching, no overlap).
    const piles = await base.evaluate((el) => {
      const groups: { left: number; right: number }[] = [];
      for (const li of el.querySelectorAll("li")) {
        const box = li.getBoundingClientRect();
        if (li.getAttribute("data-stacked") === null || groups.length === 0) {
          groups.push({ left: box.left, right: box.right });
        } else {
          const group = groups[groups.length - 1]!;
          group.left = Math.min(group.left, box.left);
          group.right = Math.max(group.right, box.right);
        }
      }
      return groups;
    });
    expect(piles.length, at).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < piles.length; i += 1) {
      expect(
        piles[i]!.left - piles[i - 1]!.right,
        `${at}: gap before pile ${i + 1}`,
      ).toBeGreaterThanOrEqual(2);
    }
    const zone = await base.boundingBox();
    expect(piles.at(-1)!.right, at).toBeLessThanOrEqual(zone!.x + zone!.width);
    if (process.env.SHOTS_DIR)
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/base-piles-${at}.png` });
    await expectNoScroll(page, at);
  }
});
