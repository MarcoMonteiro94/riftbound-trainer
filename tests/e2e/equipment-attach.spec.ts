import { expect, test, type Page } from "@playwright/test";

// #611: an Equipment on the board can be attached to a friendly unit through
// the Equip action, paying its printed cost; the board shows the attachment
// and the Equipment's Might bonus; no scroll at 1440x900, 390x844 or 844x390.
const TABLE = '[data-testid="match-table"]';
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
] as const;

async function noScroll(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    sh: document.scrollingElement!.scrollHeight,
    sw: document.scrollingElement!.scrollWidth,
    ih: window.innerHeight,
    iw: window.innerWidth,
  }));
  expect(metrics.sh, "vertical scroll").toBeLessThanOrEqual(metrics.ih);
  expect(metrics.sw, "horizontal scroll").toBeLessThanOrEqual(metrics.iw);
}

async function passChain(page: Page): Promise<void> {
  const pass = page.getByTestId("chain-action");
  await expect(pass).toHaveText(/^(Pass|Resolve)$/);
  await pass.click();
  await expect(page.getByTestId("active-seat")).toHaveText("Player 2");
  await pass.click();
  await expect(pass).not.toHaveText(/^(Pass|Resolve)$/);
}

test("plays Guardian Angel, equips it, and applies Protector's Shield's bonus without scroll", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one pass sets every viewport");
  test.setTimeout(180_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=equipment");
    await expect(page.locator(TABLE)).toBeVisible();
    const base = page.getByRole("region", { name: "Your Base" });

    // Play Guardian Angel from the hand onto the Base.
    await page.getByRole("button", { name: /^Select Guardian Angel/ }).click();
    await page.getByRole("button", { name: "Confirm play" }).click();
    await expect(base.getByRole("img", { name: /^Guardian Angel, gear/ })).toBeVisible();

    // #764: the Equip prompt opens by itself after playing it: no second Select.
    await expect(page.getByTestId("play-action")).toContainText("Equip Guardian Angel?");
    await page
      .getByTestId("play-action")
      .getByRole("button", { name: "Equip", exact: true })
      .click();
    const toast = page.getByTestId("target-toast");
    await expect(toast).toContainText("Choose target from Guardian Angel");
    await page.locator('[data-pick="eligible"]').first().click();
    await passChain(page);

    const equipped = base.getByRole("img", {
      name: /^a-unit-2, unit, cost 2, 3 Might, ready, with Guardian Angel attached$/,
    });
    await expect(equipped).toBeVisible();
    await expect(base.getByRole("img", { name: /^Guardian Angel, gear.*attached$/ })).toBeVisible();
    await expect(base.locator('[data-attached-gear="1"]')).toBeVisible();

    // Play Protector's Shield: its Quick-Draw attaches it to the same unit and adds +1 Might (Guardian Angel +1 too, #777).
    await page
      .getByRole("button", { name: /^Select Protector's Shield/ })
      .first()
      .click();
    await page.getByRole("button", { name: "Confirm play" }).click();
    await expect(page.getByTestId("target-toast")).toContainText(
      "Choose target from Protector's Shield",
    );
    await page
      .getByRole("button", { name: /^Choose a-unit-2.*with Guardian Angel attached/ })
      .click();
    await passChain(page);

    await expect(
      base.getByRole("img", {
        name: /^a-unit-2, unit, cost 2, 4 Might, ready.*with Guardian Angel, Protector's Shield attached$/,
      }),
    ).toBeVisible();
    await expect(base.locator('[data-attached-gear="2"]')).toBeVisible();
    await noScroll(page);
  }
});
