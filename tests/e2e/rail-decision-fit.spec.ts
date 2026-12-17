import { expect, test, type Page } from "@playwright/test";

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

async function fit(page: Page) {
  return page.evaluate(() => {
    const decision = document.querySelector('[data-testid="decision"]')!;
    const scrollers: string[] = [];
    for (const el of [decision, ...decision.querySelectorAll("*")]) {
      const overflow = getComputedStyle(el).overflowY;
      if (el.scrollHeight > el.clientHeight + 1 && /(auto|scroll|hidden|clip)/.test(overflow))
        scrollers.push(`${el.tagName}.${String(el.className).slice(0, 30)}`);
    }
    const confirm = [...decision.querySelectorAll("button")].find((b) =>
      /Confirm/.test(b.textContent ?? ""),
    );
    const box = confirm?.getBoundingClientRect();
    const root = document.scrollingElement!;
    return {
      scrollers,
      confirmBottom: box ? box.bottom : null,
      confirmTop: box ? box.top : null,
      innerHeight,
      pageScrolls: root.scrollHeight > root.clientHeight + 1,
    };
  });
}

for (const [width, height] of VIEWPORTS) {
  for (const scenario of SCENARIOS) {
    for (const bot of [false, true]) {
      test(`#642: ${scenario}${bot ? " vs bot" : ""} fits whole at ${width}x${height}`, async ({
        page,
      }, testInfo) => {
        test.skip(testInfo.project.name !== "desktop", "desktop rail");
        await page.setViewportSize({ width, height });
        await page.goto(`/practice?scenario=${scenario}${bot ? "&vs=bot" : ""}`);
        const decision = page.locator('[data-area="panel"] [data-testid="decision"]');
        await expect(decision).toBeVisible();
        await expect(decision.getByRole("button", { name: /Confirm/ })).toBeVisible();
        await page.waitForTimeout(300);
        const result = await fit(page);
        expect(result.scrollers, "nothing in the decision scrolls").toEqual([]);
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
