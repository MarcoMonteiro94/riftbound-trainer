import { expect, test } from "@playwright/test";

// #642: on every desktop size the board never scrolls and neither does the side panel.
// A decision waiting in the panel shows whole, its Confirm on screen, with no inner
// scroll, with or without the bot. The panel stays at native size (no zoom) and only
// the board scales to the space beside it.

const VIEWPORTS = [
  [1280, 630],
  [1366, 650],
  [1280, 720],
  [1440, 900],
  [1920, 950],
  [2560, 1300],
] as const;

const SCENARIOS = ["annie-ready-runes", "decision-fallback"] as const;

for (const [width, height] of VIEWPORTS) {
  for (const scenario of SCENARIOS) {
    for (const bot of [false, true]) {
      test(`#1163: ${scenario}${bot ? " vs bot" : ""} is centred and fits at ${width}x${height}`, async ({
        page,
      }, testInfo) => {
        test.skip(testInfo.project.name !== "desktop", "desktop viewports");
        await page.setViewportSize({ width, height });
        await page.goto(`/practice?scenario=${scenario}${bot ? "&vs=bot" : ""}`);
        const decision = page.getByTestId("decision");
        await expect(decision).toBeVisible();
        await expect(decision).toHaveAttribute("role", "dialog");
        const confirm = decision.getByRole("button", { name: /Confirm/ });
        await expect(confirm).toBeVisible();
        await page.waitForTimeout(300);
        const result = await page.evaluate(() => {
          const dialog = document.querySelector<HTMLElement>('[data-testid="decision"]')!;
          const box = dialog.getBoundingClientRect();
          const confirmButton = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find(
            (button) => /Confirm/.test(button.textContent ?? ""),
          )!;
          const confirmBox = confirmButton.getBoundingClientRect();
          const root = document.scrollingElement!;
          return {
            box: { x: box.x, y: box.y, width: box.width, height: box.height },
            confirmBottom: confirmBox.bottom,
            confirmTop: confirmBox.top,
            innerHeight,
            pageScrolls: root.scrollHeight > root.clientHeight + 1,
          };
        });
        expect(result.box.x + result.box.width / 2, "centred x").toBeCloseTo(width / 2, 0);
        expect(result.box.y + result.box.height / 2, "centred y").toBeCloseTo(height / 2, 0);
        expect(result.box.y, "dialog top inside viewport").toBeGreaterThanOrEqual(-1);
        expect(
          result.box.y + result.box.height,
          "dialog bottom inside viewport",
        ).toBeLessThanOrEqual(height + 1);
        expect(result.confirmBottom, "Confirm is on screen").not.toBeNull();
        expect(result.confirmTop!).toBeGreaterThanOrEqual(0);
        expect(result.confirmBottom!).toBeLessThanOrEqual(result.innerHeight);
        expect(result.pageScrolls, "the page does not scroll").toBe(false);
      });
    }
  }
}

test("#642: the panel stays native while the board scales to fit", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop rail");
  for (const [width, height] of [
    [1280, 630],
    [2560, 1300],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/practice?scenario=annie-ready-runes");
    await expect(page.getByTestId("table")).toBeVisible();
    await page.waitForTimeout(300);
    const read = await page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>('[data-area="panel"]')!;
      const table = document.querySelector<HTMLElement>('[data-testid="table"]')!;
      const field = table.parentElement!.parentElement!;
      const tableBox = table.getBoundingClientRect();
      const fieldBox = field.getBoundingClientRect();
      return {
        zoom: getComputedStyle(panel).zoom,
        scale: tableBox.width / table.offsetWidth,
        fillsWidth: Math.abs(tableBox.width - fieldBox.width) <= 1,
        fillsHeight: Math.abs(tableBox.height - fieldBox.height) <= 1,
      };
    });
    expect(read.zoom === "" || read.zoom === "1" || read.zoom === "normal").toBe(true);
    if (width === 1280) expect(read.scale).toBeLessThan(1);
    else expect(read.scale).toBeGreaterThan(1);
    expect(read.fillsWidth && read.fillsHeight).toBe(true);
  }
});
