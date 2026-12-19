import { expect, test, type Locator, type Page } from "@playwright/test";

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function expectFocusRing(page: Page, target: Locator) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  let focused = false;
  for (let i = 0; i < 250; i += 1) {
    await page.keyboard.press("Tab");
    focused = await target.evaluate((el) => el === document.activeElement);
    if (focused) break;
  }
  expect(focused).toBe(true);
  const ring = await target.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      style: style.outlineStyle,
      width: Number.parseFloat(style.outlineWidth),
    };
  });
  expect(ring.style).not.toBe("none");
  expect(ring.width).toBeGreaterThanOrEqual(2);
}

test("home online teaser is available and opens /online with Quick match (#926)", async ({
  page,
}) => {
  await page.goto("/");
  const home = page.getByTestId("landing");
  await expect(home).not.toContainText("Coming soon");
  await expect(home).not.toContainText("Not available yet");
  const teaser = home.getByTestId("landing-online-teaser");
  await expect(teaser).toBeVisible();
  await expect(teaser).toHaveAttribute("href", "/online");
  const box = await teaser.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await expectFocusRing(page, teaser);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await teaser.click();
  await expect(page).toHaveURL(/\/online$/);
  const quickMatch = page.getByRole("button", { name: "Quick match" });
  await expect(quickMatch).toBeVisible();
  const quickBox = await quickMatch.boundingBox();
  const watchForm = page.getByRole("form", { name: "Watch a room" });
  const formBox = await watchForm.boundingBox();
  expect(quickBox).not.toBeNull();
  expect(formBox).not.toBeNull();
  // The Quick match button keeps the 44px touch height and aligns with the form top instead of
  // stretching to the Watch a room form height (#930).
  expect(quickBox!.height).toBeGreaterThanOrEqual(44);
  expect(quickBox!.height).toBeLessThanOrEqual(52);
  expect(Math.abs(quickBox!.y - formBox!.y)).toBeLessThanOrEqual(1);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("/play online card is available and opens /online with Quick match (#926)", async ({
  page,
}) => {
  await page.goto("/play");
  await expect(page.getByTestId("play-hub")).not.toContainText("Coming soon");
  await expect(page.getByTestId("play-hub")).not.toContainText("Not available yet");
  const card = page.getByTestId("mode-online");
  await expect(card).toBeVisible();
  const cta = card.getByRole("link", { name: "Play online" });
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAttribute("href", "/online");
  const box = await cta.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await expectFocusRing(page, cta);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await cta.click();
  await expect(page).toHaveURL(/\/online$/);
  await expect(page.getByTestId("quick-match")).toBeVisible();
  await expect(page.getByRole("button", { name: "Quick match" })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
