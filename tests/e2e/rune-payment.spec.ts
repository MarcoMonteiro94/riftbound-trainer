import { expect, test, type Page } from "@playwright/test";

// The viewer is p2 in "main-two-domains": 3 ready runes (2 Calm, 1 Fury) and a-unit-2
// (cost 2, Base only) in hand.
const runes = (page: Page) => page.getByRole("region", { name: /: Runes$/ }).last();
const exhaustToggles = (page: Page) => runes(page).getByRole("button", { name: /^Exhaust / });

test.beforeEach(async ({ page }) => {
  await page.goto("/practice?scenario=main-two-domains");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(runes(page)).toContainText("3 ready · 0 exhausted");
});

async function chooseRunes(page: Page) {
  await page
    .getByRole("button", { name: /^Select a-unit-2/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Choose runes" }).click();
}

test("swapping the suggested rune pays with exactly the chosen runes", async ({ page }) => {
  await chooseRunes(page);
  const toggles = exhaustToggles(page);
  await expect(toggles.locator("xpath=self::*[@aria-pressed='true']")).toHaveCount(2);
  // Swap a suggested rune for the unused one of the other domain.
  const unused = toggles.and(page.locator('[aria-pressed="false"]'));
  await expect(unused).toHaveCount(1);
  const unusedName = (await unused.getAttribute("aria-label"))!;
  const domainOf = (label: string) => label.split(",")[0]!.replace("Exhaust ", "");
  const unusedDomain = domainOf(unusedName);
  const replaced = toggles
    .and(page.locator('[aria-pressed="true"]'))
    .and(page.locator(`:not([aria-label^="Exhaust ${unusedDomain}"])`))
    .first();
  const replacedName = (await replaced.getAttribute("aria-label"))!;
  // Locators re-resolve after each click, so hold on to the two buttons.
  const replacedButton = (await replaced.elementHandle())!;
  const unusedButton = (await unused.elementHandle())!;
  await replacedButton.click();
  await unusedButton.click();
  await expect.poll(() => unusedButton.getAttribute("aria-pressed")).toBe("true");
  await expect.poll(() => replacedButton.getAttribute("aria-pressed")).toBe("false");
  await page.getByRole("button", { name: "Confirm play" }).click();
  await expect(
    page.getByRole("region", { name: "Your Base" }).getByRole("img", { name: /^a-unit-2/ }),
  ).toHaveCount(1);
  await expect(runes(page)).toContainText("1 ready · 2 exhausted");
  // The rune left out of the payment is the one that stays ready.
  const ready = runes(page)
    .getByRole("button", { name: /^Exhaust / })
    .and(page.locator(":enabled"));
  await expect(ready).toHaveCount(1);
  await expect(ready).toHaveAccessibleName(replacedName);
});

test("a selection that does not cover the cost keeps Confirm disabled", async ({ page }) => {
  await chooseRunes(page);
  const confirm = page.getByRole("button", { name: "Confirm play" });
  await expect(confirm).toBeEnabled();
  await runes(page).locator('button[aria-pressed="true"]').first().click();
  await expect(confirm).toBeDisabled();
  await expect(runes(page)).toContainText("3 ready · 0 exhausted");
});

test("tapping a ready rune outside a play adds Energy and exhausts it", async ({ page }) => {
  const pool = page.getByRole("group", { name: "You: Rune Pool" });
  await expect(pool).toContainText("Energy 0");
  await runes(page)
    .getByRole("button", { name: /^Exhaust / })
    .first()
    .click();
  await expect(pool).toContainText("Energy 1");
  await expect(runes(page)).toContainText("2 ready · 1 exhausted");
  // The reminder is the pool's tooltip, not a sentence under the runes (#508).
  await expect(runes(page)).not.toContainText("The Rune Pool empties");
  await expect(pool).toHaveAttribute("title", /^The Rune Pool empties/);
});
