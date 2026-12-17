import { expect, test } from "@playwright/test";

// #712: home, /login and /cards announce the same card count.
test("home, login and /cards agree on the number of cards", async ({ page }) => {
  await page.goto("/cards");
  const total = (await page.getByTestId("result-count").innerText()).trim();
  expect(total).toMatch(/^\d+$/);

  await page.goto("/");
  await expect(page.getByLabel("Archive totals")).toContainText(total);
  await expect(page.getByPlaceholder(`Search ${total} cards…`)).toBeVisible();

  await page.goto("/login");
  await expect(page.getByText(`${total} cards indexed`)).toBeVisible();
});
