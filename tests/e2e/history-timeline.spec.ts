import { expect, test, type Page } from "@playwright/test";
import { openMenu } from "./helpers";

// Timeline/history navigation and log controls (#281). Scenario main-phase is
// hot-seat with viewer p1: ending turns 1, 2 and 3 makes two p1 history steps.

const table = (page: Page) => page.getByTestId("match-table");
const log = (page: Page) => page.getByTestId("turn-log");

async function endTurns(page: Page, times: number) {
  for (let i = 0; i < times; i++) {
    const before = await table(page).getAttribute("data-seq");
    const action = page.getByTestId("chain-action");
    await expect(action).toBeEnabled();
    await action.click();
    // The End Turn clears `data-seq` in the same commit as the 500ms action lock;
    // waiting for the new state avoids clicking inside the previous commit's gap.
    await expect(table(page)).not.toHaveAttribute("data-seq", before ?? "");
  }
}

async function openLog(page: Page) {
  await openMenu(page);
  const toggle = page.getByRole("button", { name: "Log", exact: true });
  if (await toggle.isVisible()) await toggle.click();
  await expect(log(page)).toBeVisible();
}

test("timeline rewinds to an earlier turn, advances, keeps keyboard focus and has no overflow", async ({
  page,
}) => {
  await page.goto("/practice?scenario=main-phase");
  await expect(table(page)).toBeVisible();
  await endTurns(page, 3);
  const before = await table(page).getAttribute("data-seq");

  await openMenu(page);
  const toggle = page.getByRole("button", { name: /History/ });
  await toggle.click();
  const timeline = page.getByTestId("history-timeline");
  await expect(timeline).toBeVisible();
  const steps = timeline.locator("[data-step-index]");
  await expect(steps).toHaveCount(2);
  await expect(steps.nth(1)).toHaveAttribute("aria-current", "step");
  // Opening the timeline focuses a step button so keyboard users can move at once.
  const focused = await page.evaluate(
    () => document.activeElement?.closest('[data-testid="history-timeline"]') !== null,
  );
  expect(focused).toBe(true);

  await steps.nth(0).click();
  await expect(table(page)).not.toHaveAttribute("data-seq", before!);
  await expect(steps.nth(0)).toHaveAttribute("aria-current", "step");
  await expect(steps.nth(1)).not.toHaveAttribute("aria-current", "step");

  await page.keyboard.press("Tab");
  const stillInTimeline = await page.evaluate(
    () => document.activeElement?.closest('[data-testid="history-timeline"]') !== null,
  );
  expect(stillInTimeline).toBe(true);

  const box = (await timeline.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  await steps.nth(1).click();
  await expect(table(page)).toHaveAttribute("data-seq", before!);
  await page.keyboard.press("Escape");
  await expect(timeline).toBeHidden();
});

test("old turns collapse by default and expand with Show earlier turns", async ({ page }) => {
  await page.goto("/practice?scenario=main-phase");
  await expect(table(page)).toBeVisible();
  await endTurns(page, 3);
  await openLog(page);
  await expect(log(page).getByRole("heading", { name: /^Turn 1\b/ })).toHaveCount(0);
  const show = page.getByRole("button", { name: "Show earlier turns", exact: true });
  await expect(show).toBeVisible();
  await show.click();
  await expect(
    log(page)
      .getByRole("heading", { name: /^Turn 1\b/ })
      .first(),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Hide earlier turns", exact: true })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("Copy log writes turn headers and seat labels to the clipboard", async ({
  page,
  browserName,
  context,
}) => {
  test.skip(browserName !== "chromium", "clipboard permissions are Chromium-only");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/practice?scenario=main-phase");
  await expect(table(page)).toBeVisible();
  await endTurns(page, 3);
  await openLog(page);
  await page.getByRole("button", { name: "Copy log", exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/Turn \d+ · You/);
  expect(copied).toContain("Player 1:");
});
