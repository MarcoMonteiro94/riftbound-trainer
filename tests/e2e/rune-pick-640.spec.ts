import { expect, test, type Page } from "@playwright/test";

// #640: Annie - Dark Child readies up to 2 runes at the end of the turn. With 6 exhausted runes
// ("annie-ready-runes-late") the row spreads over the Base while the choice is open, so every
// rune is clickable on the table (none covered at its centre), and the panel lists the runes
// one row per type with its count, with Confirm in view.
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
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

const decision = (page: Page) => page.getByTestId("decision");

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

test("Annie with 6 exhausted runes: every rune is clickable on the table, the list groups by type", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  test.setTimeout(120_000);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const at = `${viewport.width}x${viewport.height}`;
    await page.goto("/practice?scenario=annie-ready-runes-late");
    await expect(page.locator(TABLE)).toBeVisible();
    const counter = decision(page).getByTestId("objects-counter");
    await expect(counter, at).toHaveText("0 of up to 2 chosen");
    await expect(decision(page), at).toContainText("Annie - Dark Child: ready up to 2 runes");

    const picks = page.locator(TABLE).getByRole("button", { name: /^Choose .*Rune/ });
    await expect(picks, at).toHaveCount(6);
    // Every rune takes a plain click: nothing covers its centre (a trial click checks it).
    for (const pick of await picks.all()) await pick.click({ trial: true, timeout: 2_000 });
    // Each rune shows a strip a finger wide.
    const strips = await page
      .locator(`${TABLE} [data-spread] li[data-rune-id]`)
      .evaluateAll((els) =>
        els.map((el) => parseFloat((el as HTMLElement).style.getPropertyValue("--rune-visible"))),
      );
    expect(strips.length, at).toBe(6);
    for (const strip of strips) expect(strip, at).toBeGreaterThanOrEqual(40);

    // The first and the last rune of the row, on the table.
    await picks.first().click();
    await picks.last().click();
    await expect(counter, at).toHaveText("2 of up to 2 chosen");

    // The list: one row per type, the counts follow the table, Confirm in view.
    const toggle = decision(page).getByRole("button", { name: "List", exact: true });
    if (await toggle.isVisible()) await toggle.click();
    const groups = decision(page).locator("[data-rune-group]");
    await expect(groups, at).toHaveCount(2);
    await expect(groups.locator("[data-group-name]"), at).toHaveText([
      /^(Chaos|Fury) Rune$/,
      /^(Chaos|Fury) Rune$/,
    ]);
    const counts = await groups
      .locator("[data-group-count]")
      .evaluateAll((els) => els.map((el) => el.textContent));
    expect(
      counts.every((text) => /^[0-2] of 3$/.test(text ?? "")),
      at,
    ).toBe(true);
    // The whole list and Confirm fit in view together (the side column may scroll to them).
    const confirm = decision(page).getByRole("button", { name: "Confirm" });
    await confirm.scrollIntoViewIfNeeded();
    for (const group of await groups.all()) await expect(group, at).toBeInViewport();
    await expect(confirm, at).toBeInViewport();
    await expectNoScroll(page, at);

    // − in the list gives a rune back, + takes one of that type again.
    const names = await groups
      .locator("[data-group-name]")
      .evaluateAll((els) => els.map((el) => el.textContent ?? ""));
    const name = names[counts.findIndex((text) => !text!.startsWith("0"))];
    await decision(page)
      .getByRole("button", { name: `Less: ${name}` })
      .click();
    await expect(counter, at).toHaveText("1 of up to 2 chosen");
    await expect(page.locator(`${TABLE} [data-pick="chosen"]`), at).toHaveCount(1);
    await decision(page)
      .getByRole("button", { name: `More: ${name}` })
      .click();
    await expect(counter, at).toHaveText("2 of up to 2 chosen");
    await expect(page.locator(`${TABLE} [data-pick="chosen"]`), at).toHaveCount(2);
    if (await decision(page).getByRole("button", { name: "Hide list" }).isVisible()) {
      await decision(page).getByRole("button", { name: "Hide list" }).click();
    }

    const ids = await page
      .locator(`${TABLE} [data-pick="chosen"]`)
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-pick-id")));
    await confirm.click();
    await expect(page.locator("[data-pick]"), at).toHaveCount(0);
    // The row is back inside its zone once the choice closes.
    await expect(page.locator(`${TABLE} [data-spread]`), at).toHaveCount(0);
    const action = page.getByTestId("chain-action");
    await expect(action, at).toHaveText("Resolve");
    await action.click();
    await expect(action, at).toHaveText("Resolve");
    await action.click();
    await expect(page.getByTestId("chain-state"), at).toHaveText(/^Open/);
    for (const id of ids) {
      await expect(
        page.locator(`li[data-rune-id="${id}"]`),
        `${at}: ${id} readied`,
      ).not.toHaveAttribute("data-exhausted");
    }
  }
});
