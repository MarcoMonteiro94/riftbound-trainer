import { expect, test, type Page } from "@playwright/test";
import { openMenu } from "./helpers";

// The turn log panel (#121). Desktop: always beside the board. Mobile: a "Log"
// sheet opened from the header. Both projects run every test.

const log = (page: Page) => page.getByTestId("turn-log");

/** On a phone the log is a sheet: open it. On desktop it is already there. */
async function openLog(page: Page) {
  await openMenu(page);
  const toggle = page.getByRole("button", { name: "Log", exact: true });
  if (await toggle.isVisible()) await toggle.click();
  await expect(log(page)).toBeVisible();
}

async function closeLog(page: Page) {
  const close = page.getByRole("button", { name: "Close log" });
  if (await close.isVisible()) await close.click();
}

/** The viewer is p2 in "main-three-runes": 3 ready runes, a-unit-2 (cost 2) in hand. */
async function playUnit(page: Page) {
  await page.goto("/practice?scenario=main-three-runes");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await page
    .getByRole("button", { name: /^Select a-unit-2/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Play here: Your Base" }).click();
  await expect(
    page.getByRole("region", { name: "Your Base" }).getByRole("img", { name: /^a-unit-2/ }),
  ).toHaveCount(1);
}

test("after playing a unit its line is in the panel with the card's name", async ({ page }) => {
  await playUnit(page);
  await openLog(page);
  const line = log(page).getByText("You played", { exact: false });
  await expect(line).toContainText("a-unit-2");
  await expect(line.getByRole("button", { name: "a-unit-2" })).toBeVisible();
});

test("ending turn 1 starts the other seat's own Turn 1, not Turn 2 (#773)", async ({ page }) => {
  await page.goto("/practice?scenario=main-phase");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await openLog(page);
  await expect(log(page).getByRole("heading", { name: /^Turn 1\b/ })).toBeVisible();
  await expect(log(page).getByRole("heading", { name: /^Turn 2\b/ })).toHaveCount(0);
  await closeLog(page);
  await page.getByTestId("chain-action").click();
  await openLog(page);
  // Hot-seat follows the seat, so the new turn reads "Turn 1 · You" for the other player.
  await expect(log(page).getByRole("heading", { name: /^Turn 1 · You/ })).toBeVisible();
  await expect(log(page).getByRole("heading", { name: /^Turn 2\b/ })).toHaveCount(0);
});

test("tapping the card's name in the log highlights it on the table", async ({ page }) => {
  await playUnit(page);
  const card = page
    .getByRole("region", { name: "Your Base" })
    .getByRole("img", { name: /^a-unit-2/ });
  await expect(card).not.toHaveAttribute("data-highlighted", "true");
  await openLog(page);
  const name = log(page).getByRole("button", { name: "a-unit-2" }).first();
  await name.click();
  await expect(card).toHaveAttribute("data-highlighted", "true");
  await name.click();
  await page.mouse.move(0, 0);
  await expect(card).not.toHaveAttribute("data-highlighted", "true");
});

test("desktop: hovering the name highlights the card until the mouse leaves", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Hover is a desktop gesture");
  await playUnit(page);
  await openLog(page);
  const card = page
    .getByRole("region", { name: "Your Base" })
    .getByRole("img", { name: /^a-unit-2/ });
  await log(page).getByRole("button", { name: "a-unit-2" }).first().hover();
  await expect(card).toHaveAttribute("data-highlighted", "true");
  await page.mouse.move(0, 0);
  await expect(card).not.toHaveAttribute("data-highlighted", "true");
});

test("mobile: the log is a sheet that opens from the header and closes", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "The sheet is the phone layout");
  await page.goto("/practice?scenario=main-phase");
  await expect(page.getByTestId("log-section")).toBeHidden();
  await openMenu(page);
  await page.getByRole("button", { name: "Log", exact: true }).click();
  await expect(page.getByTestId("log-section")).toBeVisible();
  await page.getByRole("button", { name: "Close log" }).click();
  await expect(page.getByTestId("log-section")).toBeHidden();
});

test("desktop: the log is always in the side panel, with no drawer to open", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Desktop layout");
  await page.goto("/practice?scenario=main-phase");
  await expect(log(page)).toBeVisible();
  const panel = (await page.locator('[data-area="panel"]').boundingBox())!;
  const box = (await page.getByTestId("log-section").boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(panel.x - 1);
  expect(box.y + box.height).toBeLessThanOrEqual(panel.y + panel.height + 1);
  await expect(page.getByRole("button", { name: "Log", exact: true })).toBeHidden();
  await expect(page.getByRole("button", { name: "Close log" })).toBeHidden();
});

test("the panel follows the newest line and the page does not scroll sideways", async ({
  page,
}) => {
  await page.goto("/practice?scenario=main-phase");
  for (let i = 0; i < 6; i++) {
    const action = page.getByTestId("chain-action");
    await expect(action).toBeEnabled();
    await action.click();
    await page.waitForTimeout(50);
  }
  await openLog(page);
  const gap = await log(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  expect(gap).toBeLessThanOrEqual(2);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
