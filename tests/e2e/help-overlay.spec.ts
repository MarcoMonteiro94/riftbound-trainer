import { expect, test, type Page } from "@playwright/test";

// #577: Help opens an overlay over the board, as in RiftAtlas: each zone gets a
// short callout in free space with a line to it, the panel repeats the active
// first-match tip, and the board never scrolls.

const overlay = (page: Page) => page.getByTestId("help-overlay");
const callouts = (page: Page) => overlay(page).locator('[data-callout][data-shown="true"]');

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
] as const;

async function openHelp(page: Page) {
  const rail = page.getByRole("button", { name: "Board help" });
  if (await rail.isVisible()) await rail.click();
  else {
    const toggle = page.getByTestId("match-menu-toggle");
    if (await toggle.isVisible()) await toggle.click();
    await page.getByTestId("match-header").getByRole("button", { name: "Help" }).click();
  }
  await expect(overlay(page)).toHaveAttribute("data-state", "placed");
}

/** Callouts over each other or over the panel, lines that miss their zone, and scroll. */
async function audit(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector('[data-testid="help-overlay"]')!;
    const boxes = [...root.querySelectorAll<HTMLElement>('[data-callout][data-shown="true"]')].map(
      (element) => ({ id: element.dataset.callout!, rect: element.getBoundingClientRect() }),
    );
    const panel = root.querySelector('[data-testid="help-panel"]')!.getBoundingClientRect();
    const overlaps: string[] = [];
    const hit = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    boxes.forEach((a, i) => {
      if (hit(a.rect, panel)) overlaps.push(`${a.id}/panel`);
      for (const b of boxes.slice(i + 1)) if (hit(a.rect, b.rect)) overlaps.push(`${a.id}/${b.id}`);
    });
    const outside = boxes
      .filter(
        ({ rect }) =>
          rect.left < 0 || rect.top < 0 || rect.right > innerWidth || rect.bottom > innerHeight,
      )
      .map(({ id }) => id);
    const scroller = document.scrollingElement!;
    return {
      overlaps,
      outside,
      lines: root.querySelectorAll("svg polyline").length,
      scrolls: scroller.scrollHeight !== innerHeight || scroller.scrollWidth !== innerWidth,
    };
  });
}

test("Help opens the board overlay with callouts in free space in every viewport, zero scroll", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the viewports are set by hand");
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=main-phase");
    await expect(page.getByTestId("match-table")).toBeVisible();
    await openHelp(page);
    const where = `${viewport.width}x${viewport.height}`;
    await expect(callouts(page).first()).toBeVisible();
    const shown = await callouts(page).count();
    expect(shown, `callouts at ${where}`).toBeGreaterThanOrEqual(3);
    const result = await audit(page);
    expect(result.lines, `one line per callout at ${where}`).toBe(shown);
    expect(result.overlaps, `overlapping callouts at ${where}`).toEqual([]);
    expect(result.outside, `callouts off screen at ${where}`).toEqual([]);
    expect(result.scrolls, `the page scrolls at ${where}`).toBe(false);
    // The panel repeats the first-match tip that is active now.
    await expect(page.getByTestId("help-tip")).toContainText("Your first turn");
    await page.keyboard.press("Escape");
    await expect(overlay(page)).toHaveCount(0);
  }
});

test("the overlay is a modal that keeps focus, closes with Escape and gives focus back", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the header Help button is on screen on desktop");
  await page.goto("/practice?scenario=main-phase");
  await expect(page.getByTestId("match-table")).toBeVisible();
  const help = page.getByTestId("match-header").getByRole("button", { name: "Help" });
  await help.focus();
  await page.keyboard.press("Enter");
  await expect(overlay(page)).toHaveAttribute("role", "dialog");
  await expect(overlay(page)).toHaveAttribute("aria-modal", "true");
  await expect(overlay(page).getByRole("button", { name: "Close help" })).toBeFocused();
  for (let i = 0; i < 4; i += 1) {
    await page.keyboard.press("Tab");
    const inside = await page.evaluate(
      () => document.activeElement?.closest('[data-testid="help-panel"]') !== null,
    );
    expect(inside).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(overlay(page)).toHaveCount(0);
  await expect(help).toBeFocused();
});

test("on a phone Help opens the overlay from the board rail and Close help returns to the board", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "the phone layout");
  await page.goto("/practice?scenario=main-phase");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await openHelp(page);
  await expect(callouts(page).first()).toBeVisible();
  const result = await audit(page);
  expect(result.overlaps).toEqual([]);
  expect(result.scrolls).toBe(false);
  await overlay(page).getByRole("button", { name: "Close help" }).click();
  await expect(overlay(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Board help" })).toBeFocused();
});
