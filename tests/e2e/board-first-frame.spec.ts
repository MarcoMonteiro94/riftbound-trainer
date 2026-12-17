import { expect, test } from "@playwright/test";

// #701: the desktop board is scaled by use-board-canvas (data-canvas). Before that runs
// (the server HTML, the frames before hydration) it must not paint unscaled and then jump;
// on a phone there is no canvas and the board shows from the first frame.
const TABLE = '[data-testid="table"]';
const URL = "/dev/table?scenario=board-1440";

const opacity = (page: import("@playwright/test").Page) =>
  page.locator(TABLE).evaluate((el) => getComputedStyle(el).opacity);

test.describe("before hydration (server HTML)", () => {
  test.use({ javaScriptEnabled: false });

  test("1440x900: the unscaled board is not painted", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(URL);
    await expect(page.locator(TABLE)).toHaveCount(1);
    await expect(page.locator("[data-canvas]")).toHaveCount(0);
    expect(await opacity(page)).toBe("0");
  });

  test("390x844: the phone board shows from the first frame", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(URL);
    await expect(page.locator(TABLE)).toHaveCount(1);
    expect(await opacity(page)).toBe("1");
  });
});

test("1440x900: the board shows once it is scaled", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(URL);
  await expect(page.locator("[data-canvas]")).toHaveAttribute("data-canvas", "true");
  expect(await opacity(page)).toBe("1");
});

test("1440x900 practice: the board shows once it is scaled", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator("[data-canvas]")).toHaveAttribute("data-canvas", "true");
  expect(await opacity(page)).toBe("1");
});
