import { expect, test, type Page } from "@playwright/test";

// #535: first-match tips are coach marks. They sit next to the zone they talk
// about, with a line to it, never cover a control, and wait as a chip when a
// decision leaves no room.

const coach = (page: Page) => page.getByTestId("coach-mark");
const tip = (page: Page) => page.getByTestId("onboarding-tip");
const chip = (page: Page) => page.getByTestId("onboarding-tip-chip");

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

const SCENARIOS = [
  "opening",
  "main-phase",
  "spell-on-chain",
  "decision-choose-option",
  "decision-choose-objects",
  "screenshot-combat",
  "large-hand",
] as const;

/** Controls whose centre is under the coach mark, and whether the page scrolls. */
async function audit(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector('[data-testid="coach-mark"]');
    const covered: string[] = [];
    const controls = document.querySelectorAll<HTMLElement>(
      'button, a[href], [role="button"], input, select, [data-area="hand"] *',
    );
    for (const control of controls) {
      if (root?.contains(control)) continue;
      if (control.closest('[inert], [aria-hidden="true"]')) continue;
      const rect = control.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const hit = document.elementFromPoint(x, y);
      if (hit !== null && root?.contains(hit)) {
        covered.push(control.getAttribute("aria-label") ?? control.textContent?.trim() ?? "?");
      }
    }
    // #577: a shown tip card never lies over a board zone or a card.
    const overlaps: string[] = [];
    const shown = root?.querySelector<HTMLElement>('[data-testid="onboarding-tip"]');
    if (shown && root?.getAttribute("data-state") === "placed") {
      const a = shown.getBoundingClientRect();
      if (a.width > 0 && a.height > 0) {
        const zones = document.querySelectorAll<HTMLElement>(
          '[data-area="you"] section[aria-label], [data-area="opponent"] section[aria-label], [data-area="battlefields"], :is([data-card-id], [data-hidden="true"]):not([data-area="battlefield"])',
        );
        for (const zone of zones) {
          if (root.contains(zone)) continue;
          const b = zone.getBoundingClientRect();
          if (b.width < 1 || b.height < 1) continue;
          const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (x > 1 && y > 1)
            overlaps.push(
              zone.getAttribute("aria-label") ?? zone.dataset.cardId ?? zone.dataset.area ?? "?",
            );
        }
      }
    }
    const scroller = document.scrollingElement!;
    return {
      covered,
      overlaps,
      scrolls: scroller.scrollHeight !== innerHeight || scroller.scrollWidth !== innerWidth,
      state: root?.getAttribute("data-state") ?? null,
    };
  });
}

test("a tip never covers a control and the board never scrolls, in every viewport", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the viewports are set by hand");
  test.setTimeout(180_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const scenario of SCENARIOS) {
      await page.goto(`/practice?scenario=${scenario}`);
      await expect(page.getByTestId("match-table")).toBeVisible();
      // Let the coach mark settle after the board's own layout passes.
      // #696: large-hand is turn 13, past the first-turn tip, so no coach mark exists there.
      if (scenario !== "large-hand") {
        await expect(coach(page)).not.toHaveAttribute("data-state", "measuring");
      }
      await page.waitForTimeout(150);
      const where = `${scenario} at ${viewport.width}x${viewport.height}`;
      // The tip re-places while the hand eases in, so check the settled board.
      await expect
        .poll(
          async () => {
            const result = await audit(page);
            return { covered: result.covered, overlaps: result.overlaps, scrolls: result.scrolls };
          },
          {
            message: `controls or zones under the tip, or the page scrolls, ${where}`,
            timeout: 3_000,
          },
        )
        .toEqual({ covered: [], overlaps: [], scrolls: false });
    }
  }
});

test("with a decision pending and a tip active, every decision button is the element at its centre", async ({
  page,
}) => {
  for (const scenario of ["decision-choose-option", "decision-choose-objects"]) {
    await page.goto(`/practice?scenario=${scenario}`);
    const decision = page.getByTestId("decision");
    await expect(decision).toBeVisible();
    await expect(coach(page)).toHaveCount(1);
    await expect(coach(page)).not.toHaveAttribute("data-state", "measuring");
    await page.waitForTimeout(150);
    const buttons = await decision.getByRole("button").all();
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      if (!(await button.isVisible())) continue;
      const own = await button.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return true;
        const hit = document.elementFromPoint(x, y);
        return hit !== null && element.contains(hit);
      });
      expect(own, `${scenario}: "${await button.textContent()}" is not covered`).toBe(true);
    }
  }
});

test("a desktop tip draws a line to its zone and opens from its chip", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the desktop board");
  await page.goto("/practice?scenario=main-phase");
  // #685: the tip stays off the side panel; with no room on the board it waits as a chip.
  await expect(coach(page)).toHaveAttribute("data-state", /placed|waiting/);
  const line = coach(page).locator("svg polyline");
  await expect(line).toHaveCount(1);
  const runes = (await page
    .locator('[data-area="you"] section[aria-label$=": Runes"]')
    .first()
    .boundingBox())!;
  const end = await line.evaluate((element) => {
    const points = element.getAttribute("points")!.trim().split(/\s+/);
    const [x, y] = points[points.length - 1]!.split(",").map(Number);
    return { x: x!, y: y! };
  });
  // The line ends on the runes zone it talks about.
  expect(end.x).toBeGreaterThanOrEqual(runes.x - 1);
  expect(end.x).toBeLessThanOrEqual(runes.x + runes.width + 1);
  expect(end.y).toBeGreaterThanOrEqual(runes.y - 1);
  expect(end.y).toBeLessThanOrEqual(runes.y + runes.height + 1);
  if ((await coach(page).getAttribute("data-state")) === "waiting") await chip(page).click();
  await expect(tip(page)).toBeVisible();
  await expect(tip(page)).toContainText("Your first turn");
});

test("on a phone the tip waits behind a pending decision, then shows as a chip that opens and closes", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "the phone layout");
  await page.goto("/practice?scenario=decision-choose-option");
  const decision = page.getByTestId("decision");
  await expect(decision).toBeVisible();
  await expect(coach(page)).toHaveAttribute("data-state", "hidden");
  await expect(tip(page)).toBeHidden();
  await expect(chip(page)).toBeHidden();

  await decision.getByRole("button", { name: "Minimize" }).click();
  await expect(coach(page)).toHaveAttribute("data-state", "waiting");
  await expect(chip(page)).toBeVisible();
  await chip(page).click();
  await expect(coach(page)).toHaveAttribute("data-state", "open");
  await expect(tip(page)).toBeVisible();
  await expect(tip(page)).toHaveAttribute("role", "dialog");
  await expect(tip(page).getByRole("button", { name: "Later" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(coach(page)).toHaveAttribute("data-state", "waiting");
  await expect(chip(page)).toBeFocused();

  await chip(page).click();
  await tip(page).getByRole("button", { name: "Dismiss tip" }).click();
  await expect(page.locator('[data-testid="coach-mark"][data-tip="firstChain"]')).toHaveCount(0);
  await expect(decision).toHaveAttribute("data-collapsed", "true");
});
