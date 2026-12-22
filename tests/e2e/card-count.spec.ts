import { expect, test } from "@playwright/test";

// #712/#1042: home and /cards announce the same card count.
// #1307: the login wall intentionally shows no catalog numbers or card art.
test("home and /cards agree on the number of cards and login shows none", async ({
  page,
  browser,
}) => {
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
    await expect(guestPage.getByTestId("login-screen")).toBeVisible();
    await expect(guestPage.getByTestId("login-invite-only")).toHaveText("Invite only");
    await expect(guestPage.getByText(`${total} cards indexed`)).toHaveCount(0);
    expect(await guestPage.getByTestId("login-screen").innerText()).not.toContain(total);
  } finally {
    await guest.close();
  }
});
