import { expect, test, type Page } from "@playwright/test";

// #510: /dev/table renders the Table inside the game screen's shell (fixed 100dvh frame,
// header, field and rail), with the scenario list as a collapsed menu in the header, so it
// never covers the board and the page never scrolls.
const PREVIEW = "/dev/table?scenario=full-board";
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
];

async function box(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
}

test("the preview fits each viewport and the scenario menu stays off the board", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "all reference viewports in one pass");
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.goto(PREVIEW);
    await expect(page.getByTestId("table")).toBeVisible();
    const size = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      scrollWidth: document.documentElement.scrollWidth,
      innerHeight: window.innerHeight,
      innerWidth: window.innerWidth,
    }));
    expect(size.scrollHeight, `${viewport.width}x${viewport.height}`).toBe(size.innerHeight);
    expect(size.scrollWidth, `${viewport.width}x${viewport.height}`).toBe(size.innerWidth);

    // Collapsed by default: the links are not on screen and the header sits above the field
    // (#503: on desktop it heads the side panel beside the field instead).
    const nav = page.getByRole("navigation", { name: "Previews" });
    await expect(nav).toBeHidden();
    const header = await box(page, '[data-testid="table-preview"] > header');
    const field = await box(page, '[data-testid="table-preview"] [data-area="field"]');
    if (viewport.width >= 900 && viewport.height > 500)
      expect(header.left).toBeGreaterThanOrEqual(field.right - 1);
    else expect(header.bottom).toBeLessThanOrEqual(field.top + 1);
    expect(field.bottom).toBeLessThanOrEqual(viewport.height + 1);
    expect(field.right).toBeLessThanOrEqual(viewport.width + 1);
  }
});

test("the scenario menu opens, lists every preview and closes after a pick", async ({ page }) => {
  await page.goto(PREVIEW);
  const picker = page.getByTestId("preview-picker");
  await expect(picker.locator("summary")).toHaveText(/Scenario\s*full-board/);
  await picker.locator("summary").click();
  const nav = page.getByRole("navigation", { name: "Previews" });
  await expect(nav).toBeVisible();
  await expect(nav.getByRole("link", { name: "full-board", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const pick = nav.getByRole("link", { name: "main-phase", exact: true });
  await pick.scrollIntoViewIfNeeded();
  await pick.click();
  await expect(page).toHaveURL(/scenario=main-phase/);
  await expect(picker.locator("summary")).toHaveText(/Scenario\s*main-phase/);
  await expect(nav).toBeHidden();
  await expect(page.getByTestId("battlefield-status")).toHaveText(["Uncontrolled", "Uncontrolled"]);
});

test("Escape and a click outside close the scenario menu and return focus to its button", async ({
  page,
}) => {
  await page.goto(PREVIEW);
  const summary = page.getByTestId("preview-picker").locator("summary");
  const nav = page.getByRole("navigation", { name: "Previews" });

  await summary.click();
  await expect(nav).toBeVisible();
  await nav.getByRole("link", { name: "opening", exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(nav).toBeHidden();
  await expect(summary).toBeFocused();
  await expect(page).toHaveURL(/scenario=full-board/);

  await summary.click();
  await expect(nav).toBeVisible();
  const field = await page
    .locator('[data-testid="table-preview"] [data-area="field"]')
    .boundingBox();
  await page.mouse.click(field!.x + 8, field!.y + field!.height - 8);
  await expect(nav).toBeHidden();
  await expect(summary).toBeFocused();
});
