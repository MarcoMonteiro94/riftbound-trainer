import { expect, test, type Locator, type Page } from "@playwright/test";
import { useClassicMainButton } from "./helpers";

// #618: "gear-combat" is a Combat at Navori Fighting Pit where your Pouty Poro
// attacks equipped with Long Sword and you hold Focus; Doran's Shield waits
// unattached at your Base. Pass Focus is clicked as a player clicks it (no
// force), the gear rides inside its unit and nothing covers the battlefield.
test.beforeEach(async ({ page }) => {
  await useClassicMainButton(page);
});

const VIEWPORTS = [
  { project: "desktop", viewport: { width: 1440, height: 900 } },
  { project: "mobile", viewport: { width: 844, height: 390 } },
  { project: "mobile", viewport: { width: 390, height: 844 } },
] as const;

type Box = { x: number; y: number; width: number; height: number };

async function box(locator: Locator): Promise<Box> {
  const found = await locator.boundingBox();
  if (found === null) throw new Error(`no box for ${locator}`);
  return found;
}

const inside = (inner: Box, outer: Box) =>
  inner.x >= outer.x - 1 &&
  inner.y >= outer.y - 1 &&
  inner.x + inner.width <= outer.x + outer.width + 1 &&
  inner.y + inner.height <= outer.y + outer.height + 1;

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width - 1 &&
  b.x < a.x + a.width - 1 &&
  a.y < b.y + b.height - 1 &&
  b.y < a.y + a.height - 1;

const pit = (page: Page) => page.getByRole("region", { name: "Battlefield Navori Fighting Pit" });
const prompt = (page: Page) => page.getByTestId("battlefield-prompt");
const passFocus = (page: Page) => prompt(page).getByRole("button", { name: "Pass Focus" });

for (const { project, viewport } of VIEWPORTS) {
  const label = `${viewport.width}x${viewport.height}`;

  test.describe(label, () => {
    test.beforeEach(async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== project, `${project} layout`);
      await page.setViewportSize(viewport);
      await page.goto("/practice?scenario=gear-combat");
      await expect(prompt(page)).toHaveAttribute("data-anchored", "true");
    });

    test("Pass Focus is on top of the cards and takes a plain click", async ({ page }) => {
      const button = passFocus(page);
      const target = await box(button);
      const topmost = await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.textContent?.trim(),
        { x: target.x + target.width / 2, y: target.y + target.height / 2 },
      );
      expect(topmost).toBe("Pass Focus");
      await button.click();
      await expect(page.getByText(/passed Focus to/).first()).toBeAttached();
    });

    test("the attached gear sits inside its unit and no unit covers the battlefield card", async ({
      page,
    }) => {
      const bf = pit(page);
      const unit = bf.getByRole("img", { name: /^Pouty Poro, .*, with Long Sword attached$/ });
      const gear = bf.getByRole("img", { name: /^Long Sword, gear.*, attached$/ });
      await expect(gear).toBeVisible();
      expect(inside(await box(gear), await box(unit))).toBe(true);
      // The gear is not also a loose card at the battlefield.
      await expect(bf.getByTestId("battlefield-gear")).toHaveCount(0);

      const art = await box(bf.locator("[data-bf-art]"));
      const units = bf.locator('[data-card-type="unit"]');
      expect(await units.count()).toBe(3);
      for (const card of await units.all()) expect(overlaps(await box(card), art)).toBe(false);
      expect(overlaps(await box(prompt(page)), art)).toBe(false);
    });

    test("unattached gear stays at the Base, smaller than a unit", async ({ page }) => {
      const base = page.locator('[data-area="you"]');
      const shield = base.getByRole("img", { name: /^Doran's Shield, gear/ });
      const poro = base.getByRole("img", { name: /^Pouty Poro, unit/ });
      const [shieldBox, poroBox] = [await box(shield), await box(poro)];
      // The Base unit is exhausted (turned 90°): its long side is its width.
      expect(shieldBox.height).toBeLessThan(Math.max(poroBox.width, poroBox.height));
    });

    test("no clipped prompt text and no scroll", async ({ page }) => {
      const clipped = await prompt(page).evaluate((root) =>
        [root, ...root.querySelectorAll("*")]
          .filter((el) => el.clientWidth > 1 && getComputedStyle(el).overflow !== "visible")
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.textContent),
      );
      expect(clipped).toEqual([]);
      const scroll = await page.evaluate(() => ({
        x: document.documentElement.scrollWidth - window.innerWidth,
        y: document.documentElement.scrollHeight - window.innerHeight,
      }));
      expect(scroll.x).toBeLessThanOrEqual(0);
      expect(scroll.y).toBeLessThanOrEqual(0);
    });
  });
}
