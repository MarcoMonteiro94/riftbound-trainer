import { expect, test, type Page } from "@playwright/test";
import { useClassicMainButton } from "./helpers";

// #541: hovering a battlefield opens its large preview beside the zone, never
// over the zone's units or the showdown card, and a click on the board closes it.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await useClassicMainButton(page);
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
] as const;

const overlap = (a: DOMRect | Box, b: DOMRect | Box) =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 &&
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1;
type Box = { x: number; y: number; width: number; height: number };

async function noScroll(page: Page, at: string) {
  const s = await page.evaluate(() => ({
    sh: document.documentElement.scrollHeight,
    sw: document.documentElement.scrollWidth,
    ih: innerHeight,
    iw: innerWidth,
  }));
  expect(s.sh, at).toBeLessThanOrEqual(s.ih);
  expect(s.sw, at).toBeLessThanOrEqual(s.iw);
}

for (const viewport of VIEWPORTS) {
  const at = `${viewport.width}x${viewport.height}`;

  test(`the battlefield preview opens beside its zone and closes on click at ${at}`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "hover, desktop only");
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=incinerate");
    const zone = page
      .locator('[data-area="battlefield"]')
      .filter({
        has: page.getByRole("button", { name: /^Preview / }),
      })
      .first();
    await expect(zone).toBeVisible();
    const art = zone.getByRole("button", { name: /^Preview / });
    await art.hover();
    const preview = page.getByTestId("card-preview");
    await expect(preview).toBeVisible();

    const p = (await preview.boundingBox())!;
    const z = (await zone.boundingBox())!;
    expect(overlap(p, z), `${at}: preview off its battlefield`).toBe(false);
    for (const unit of await zone.getByRole("img").all()) {
      expect(overlap(p, (await unit.boundingBox())!), `${at}: preview off the units`).toBe(false);
    }
    const prompt = page.getByTestId("battlefield-prompt");
    if (await prompt.isVisible().catch(() => false)) {
      expect(
        overlap(p, (await prompt.boundingBox())!),
        `${at}: preview off the showdown card`,
      ).toBe(false);
    }
    expect(p.x, at).toBeGreaterThanOrEqual(0);
    expect(p.x + p.width, at).toBeLessThanOrEqual(viewport.width);
    expect(p.y + p.height, at).toBeLessThanOrEqual(viewport.height);
    await noScroll(page, at);

    // A click on the board is an action: the preview closes and stays closed under the pointer.
    await zone.click({ position: { x: 4, y: 4 } });
    await expect(preview).toHaveCount(0);
    await page.waitForTimeout(400);
    await expect(preview).toHaveCount(0);
  });
}
