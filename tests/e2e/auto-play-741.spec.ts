import { expect, test, type Page } from "@playwright/test";

// #741: Rocket Barrage with only the player's own Recurve Bow as a legal target
// has no decision: the engine picks the mode and target itself. The confirmation
// shows both, with the friendly-target warning, before Play (and Cancel backs out).
const TABLE = '[data-testid="match-table"]';

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

async function noPageScroll(page: Page) {
  const scroll = await page.evaluate(() => ({
    sh: document.documentElement.scrollHeight,
    sw: document.documentElement.scrollWidth,
    ih: innerHeight,
    iw: innerWidth,
  }));
  expect(scroll.sh).toBeLessThanOrEqual(scroll.ih);
  expect(scroll.sw).toBeLessThanOrEqual(scroll.iw);
}

test("Rocket Barrage shows its auto-picked mode and own gear before Play", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  test.setTimeout(90_000);
  for (const viewport of VIEWPORTS) {
    const at = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=rocket-barrage-own-gear");
    await expect(page.locator(TABLE), at).toBeVisible();
    await page
      .getByRole("button", { name: /^Select Rocket Barrage/ })
      .first()
      .click();

    const toast = page.getByTestId("auto-play-toast");
    await expect(toast, at).toBeVisible();
    await expect(page.getByTestId("auto-play-summary"), at).toHaveText(
      "Rocket Barrage: Kill a gear → Recurve Bow (yours)",
    );
    await expect(page.getByTestId("auto-play-warning"), at).toHaveText(
      "No enemy targets: only friendly targets are legal.",
    );
    await noPageScroll(page);

    // Cancel backs out: nothing was played and the preview goes away.
    await page.getByRole("button", { name: "Cancel" }).first().click();
    await expect(toast, at).toHaveCount(0);

    await page
      .getByRole("button", { name: /^Select Rocket Barrage/ })
      .first()
      .click();
    await page.getByRole("button", { name: "Confirm play" }).click();
    await expect(toast, at).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Chain", exact: true, includeHidden: true }),
      at,
    ).toContainText("Rocket Barrage");
    await noPageScroll(page);
  }
});
