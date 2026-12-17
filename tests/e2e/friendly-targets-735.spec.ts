import { expect, test, type Page } from "@playwright/test";

// #735: when every legal target of a play belongs to the player (Disintegrate
// with no enemy unit on a battlefield), the target prompt counts friendly and
// enemy targets, warns, and asks for a second click to confirm the target.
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

test("Disintegrate with only friendly targets warns and needs Confirm", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  test.setTimeout(90_000);
  for (const viewport of VIEWPORTS) {
    const at = `${viewport.width}x${viewport.height}`;
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=disintegrate-friendlies");
    await expect(page.locator(TABLE), at).toBeVisible();
    await page
      .getByRole("button", { name: /^Select Disintegrate/ })
      .first()
      .click();
    await page.getByRole("button", { name: "Confirm play" }).click();

    const toast = page.getByTestId("target-toast");
    await expect(toast, at).toBeVisible();
    await expect(toast, at).toContainText("Choose target from Disintegrate");
    await expect(page.getByTestId("target-toast-sides"), at).toHaveText("2 friendly · 0 enemy");
    await expect(page.getByTestId("target-toast-warning"), at).toHaveText(
      "No enemy targets: only friendly targets are legal.",
    );
    const eligible = page.locator('[data-pick="eligible"]');
    await expect(eligible, at).toHaveCount(2);
    await expect(toast.getByRole("button", { name: "Confirm target" }), at).toBeDisabled();
    await noPageScroll(page);

    // The first tap only selects the friendly target: the spell is not committed yet.
    const target = eligible.first();
    const targetId = await target.getAttribute("data-pick-id");
    await target.click();
    await expect(page.locator('[data-pick="chosen"]'), at).toHaveCount(1);
    await expect(toast, at).toBeVisible();
    await expect(page.getByTestId("target-arrow"), at).toHaveCount(0);

    // The second click confirms it and puts the play on the chain.
    const confirm = toast.getByRole("button", { name: "Confirm target" });
    await expect(confirm, at).toBeEnabled();
    await confirm.click();
    await expect(toast, at).toHaveCount(0);
    await expect(page.locator("[data-pick]"), at).toHaveCount(0);
    await expect(page.getByTestId("target-arrow"), at).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Chain", exact: true, includeHidden: true }),
      at,
    ).toContainText("Disintegrate");
    expect(targetId).toBeTruthy();
    await noPageScroll(page);
  }
});
