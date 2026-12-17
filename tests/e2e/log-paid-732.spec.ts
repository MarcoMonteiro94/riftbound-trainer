import { expect, test } from "@playwright/test";

// #732: paying a card's cost is one log line ("You paid 4: …"), not one per Rune.
test.setTimeout(60_000);

test("a cost paid with several Runes shows one paid line", async ({ page }) => {
  await page.goto("/practice?scenario=accelerate");
  await page
    .getByRole("button", { name: /^Select a-unit-2/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Play here: Your Base" }).click();
  await page.getByTestId("decision").getByRole("button", { name: "Yes" }).click();
  await expect(page.getByTestId("decision")).toContainText("No decision pending.");

  const log = page.getByTestId("turn-log");
  await expect(log).toContainText(/You paid \d+: /, { useInnerText: false });
  await expect(log).not.toContainText(/exhausted .*Rune and added/, { useInnerText: false });
  await page.screenshot({ path: test.info().outputPath("log-paid.png") });
});
