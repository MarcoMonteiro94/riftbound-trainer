import { expect, test, type Locator, type Page } from "@playwright/test";

// #638: on a phone, a tap that acts (here, choosing Long Sword's target) never
// leaves the large preview open over the table: the mouse pointer Chrome's
// touch emulation leaves resting on the card must not open the hover preview,
// and the chain's Resolve stays visible and takes a plain tap.
const TABLE = '[data-testid="match-table"]';

async function center(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error(`no box for ${locator}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function chooseLongSwordTarget(page: Page, how: "mouse" | "tap"): Promise<void> {
  // #641 resolves a lone mandatory trigger by itself: off, Long Sword's waits for Resolve.
  await page.addInitScript(() =>
    window.localStorage.setItem("riftbound.autoResolveTriggers", "false"),
  );
  await page.goto("/practice?scenario=gear-combat&vs=bot");
  await expect(page.locator(TABLE)).toBeVisible();
  await page
    .getByRole("button", { name: /^Select Long Sword/ })
    .first()
    .click();
  await page.getByRole("button", { name: /^Confirm play/ }).click();
  await expect(page.getByTestId("target-toast")).toBeVisible();
  const poro = page.locator('[data-area="you"]').getByRole("img", { name: /^Pouty Poro, unit/ });
  const { x, y } = await center(poro.first());
  if (how === "mouse") await page.mouse.click(x, y);
  else await page.touchscreen.tap(x, y);
  await expect(page.getByTestId("target-toast")).toHaveCount(0);
}

for (const how of ["mouse", "tap"] as const) {
  test(`phone: the ${how} that picks a target leaves no preview over Resolve`, async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "a screen without hover");
    await chooseLongSwordTarget(page, how);
    const resolve = page.getByTestId("chain-action");
    await expect(resolve).toHaveText("Resolve");
    // The hover delay is 250 ms: well past it, nothing has opened.
    await page.waitForTimeout(1500);
    await expect(page.getByTestId("card-preview")).toHaveCount(0);
    const at = await center(resolve);
    const topmost = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.textContent?.trim(),
      at,
    );
    expect(topmost).toBe("Resolve");
    await page.touchscreen.tap(at.x, at.y);
    await expect(page.getByText(/Long Sword/).first()).toBeAttached();
    await expect(resolve).not.toHaveText("Resolve");
  });
}
