import { expect, test } from "@playwright/test";

// #712: home, /login and /cards announce the same card count (#1042: /cards exige sessão).
test("home, login and /cards agree on the number of cards", async ({ page, browser }) => {
  await page.goto("/cards");
  const total = (await page.getByTestId("result-count").innerText()).trim();
  expect(total).toMatch(/^\d+$/);

  await page.goto("/");
  await expect(page.getByLabel("Archive totals")).toContainText(total);
  await expect(page.getByPlaceholder(`Search ${total} cards…`)).toBeVisible();

  const guest = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    const guestPage = await guest.newPage();
    await guestPage.goto("/login");
    await expect(guestPage.getByText(`${total} cards indexed`)).toBeVisible();
  } finally {
    await guest.close();
  }
});
