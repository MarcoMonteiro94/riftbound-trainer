import { expect, test, type Page } from "@playwright/test";

// #533: a "choose objects" decision is answered on the table. Every candidate (a
// rune, a unit, the legend, a battlefield) is a cyan toggle in place, the rest
// sits dimmed, a tap updates the counter and the panel list follows; the
// chosen ones stay marked until the decision closes. Two scenarios:
// "annie-ready-runes" (Annie readies up to 2 exhausted runes) and
// "decision-choose-objects" (a spell exhausts up to 2 of 4 units).
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const TABLE = '[data-testid="match-table"]';

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

const decision = (page: Page) => page.getByTestId("decision");

async function open(page: Page, scenario: string) {
  await page.goto(`/practice?scenario=${scenario}`);
  await expect(page.locator(TABLE)).toBeVisible();
}

/**
 * The panel list follows the table: `count` of its items are pressed. On a
 * phone it folds behind "List" (#533); open it to look, then fold it again so
 * the sheet is back to a bar under the table.
 */
async function expectListPressed(page: Page, count: number, at: string) {
  const toggle = decision(page).getByRole("button", { name: "List", exact: true });
  const folded = await toggle.isVisible();
  if (folded) await toggle.click();
  await expect(
    decision(page).getByRole("list").getByRole("button", { pressed: true }),
    at,
  ).toHaveCount(count);
  if (folded) await decision(page).getByRole("button", { name: "Hide list" }).click();
}

/** The rune rows of the panel list (#640) add up to `count` chosen. */
async function expectGroupsChosen(page: Page, count: number, at: string) {
  const toggle = decision(page).getByRole("button", { name: "List", exact: true });
  const folded = await toggle.isVisible();
  if (folded) await toggle.click();
  const counts = await decision(page)
    .locator("[data-group-count]")
    .evaluateAll((els) => els.map((el) => Number(el.textContent!.split(" of ")[0])));
  expect(
    counts.reduce((sum, n) => sum + n, 0),
    at,
  ).toBe(count);
  if (folded) await decision(page).getByRole("button", { name: "Hide list" }).click();
}

async function expectNoScroll(page: Page, at: string) {
  const scroll = await page.evaluate(() => ({
    sh: document.documentElement.scrollHeight,
    sw: document.documentElement.scrollWidth,
    ih: innerHeight,
    iw: innerWidth,
  }));
  expect(scroll.sh, `${at}: no vertical scroll`).toBeLessThanOrEqual(scroll.ih);
  expect(scroll.sw, `${at}: no horizontal scroll`).toBeLessThanOrEqual(scroll.iw);
}

test("Annie: tap 2 exhausted runes on the table, 2 of up to 2, Confirm readies them", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  test.setTimeout(90_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const at = `${viewport.width}x${viewport.height}`;
    await open(page, "annie-ready-runes");
    const counter = decision(page).getByTestId("objects-counter");
    await expect(counter, at).toHaveText("0 of up to 2 chosen");

    const runes = page.locator(TABLE);
    const picks = runes.getByRole("button", { name: /^Choose .*Rune/ });
    await expect(picks, at).toHaveCount(2);
    for (const pick of await picks.all()) {
      await expect(pick, at).toHaveAttribute("data-pick", "eligible");
      await expect(pick.locator('[data-target="target"]'), at).toHaveCount(1);
    }
    // Non-candidates on the table are dimmed.
    const dimmed = page.locator(`${TABLE} [data-target="illegal"]`).first();
    await expect(dimmed, at).toHaveCSS("opacity", "0.45");

    await picks.nth(0).click();
    await expect(counter, at).toHaveText("1 of up to 2 chosen");
    await picks.nth(1).click();
    await expect(counter, at).toHaveText("2 of up to 2 chosen");
    await expect(runes.locator('[data-pick="chosen"]'), at).toHaveCount(2);
    // The panel list follows the table: runes list one row per type (#640).
    await expectGroupsChosen(page, 2, at);
    await expectNoScroll(page, at);

    const ids = await picks.evaluateAll((els) => els.map((el) => el.getAttribute("data-pick-id")));
    await decision(page).getByRole("button", { name: "Confirm" }).click();
    await expect(page.locator("[data-pick]"), at).toHaveCount(0);
    // Annie is on the chain; both seats pass (hot-seat) and it resolves.
    const action = page.getByTestId("chain-action");
    await expect(action, at).toHaveText("Resolve");
    await action.click();
    // #537: the last pass resolves the item; #594: the owner sees Resolve too.
    await expect(action, at).toHaveText("Resolve");
    await action.click();
    await expect(page.getByTestId("chain-state"), at).toHaveText(/^Open/);
    for (const id of ids) {
      const slot = page.locator(`li[data-rune-id="${id}"]`);
      await expect(slot, `${at}: ${id} readied`).not.toHaveAttribute("data-exhausted");
    }
  }
});

test("a spell: tap 1 unit on the table, the list follows, Confirm targets it", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  test.setTimeout(90_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const at = `${viewport.width}x${viewport.height}`;
    await open(page, "decision-choose-objects");
    const counter = decision(page).getByTestId("objects-counter");
    const units = page.locator(TABLE).getByRole("button", { name: /^Choose / });
    await expect(units, at).toHaveCount(4);

    // #1163: the centred decision covers part of the row; Minimize exposes the table.
    await decision(page).getByRole("button", { name: "Minimize" }).click();
    await expect(decision(page)).toHaveAttribute("data-collapsed", "true");
    await units.nth(0).click();
    await expect(units.nth(0), at).toHaveAttribute("data-pick", "chosen");
    // Tapping again un-chooses, tapping once more chooses back.
    await units.nth(0).click();
    await expect(units.nth(0), at).toHaveAttribute("data-pick", "eligible");
    await units.nth(0).click();
    await expect(units.nth(0), at).toHaveAttribute("data-pick", "chosen");
    await expectNoScroll(page, at);

    await decision(page).getByRole("button", { name: "Show decision" }).click();
    await expect(decision(page)).toHaveAttribute("role", "dialog");
    await expect(counter, at).toHaveText("1 of up to 2 chosen");
    await expectListPressed(page, 1, at);
    await decision(page).getByRole("button", { name: "Confirm" }).click();
    await expect(decision(page), at).toContainText("No decision pending.");
    await expect(page.locator("[data-pick]"), at).toHaveCount(0);
    // The spell sits on the chain with a cyan arrow to the one unit chosen.
    await expect(page.locator('[data-testid="target-arrow"] g[data-target-id]'), at).toHaveCount(1);
  }
});
