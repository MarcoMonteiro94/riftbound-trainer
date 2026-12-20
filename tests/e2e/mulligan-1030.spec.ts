/**
 * #1030 na prática contra o bot: o prompt do humano abre na hora, mesmo quando
 * o Bot é o First Player (seed 3, setup automático), sem esperar o mulligan do
 * Bot; o Bot nunca mostra a mão. A troca de 2 cartas resolve quando os dois
 * travam e a partida segue para o First Player.
 */

import { expect, test, type Page } from "@playwright/test";

const openingCards = (page: Page) =>
  page
    .getByTestId("mulligan")
    .getByRole("list", { name: "Opening hand" })
    .locator("button[data-card-id]");

const cardIds = (locator: ReturnType<typeof openingCards>) =>
  locator.evaluateAll((buttons) => buttons.map((button) => button.getAttribute("data-card-id")!));

test("practice vs Bot: Your mulligan opens immediately for both seats and swaps 2 cards", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  await page.goto("/practice?seed=3&vs=bot&setup=auto");
  // Seed 3 has the Bot as First Player: the old sequential flow showed "Bot's mulligan" first.
  await expect(page.getByRole("heading", { name: "Your mulligan" })).toBeVisible();
  await expect(page.getByTestId("mulligan")).toContainText("First Player: Bot");
  await expect(page.getByTestId("bot-mulligan")).toHaveCount(0);
  await expect(
    page.getByTestId("mulligan").getByRole("list", { name: /Bot's hand: 4 cards/ }),
  ).toBeVisible();
  await testInfo.attach("practice-mulligan-bot-simultaneous", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  const opening = await cardIds(openingCards(page));
  expect(opening).toHaveLength(4);
  await openingCards(page).nth(0).click();
  await openingCards(page).nth(1).click();
  await page.getByRole("button", { name: "Confirm mulligan" }).click();

  // Once the Bot also locks in, the swap resolves and the First Player starts.
  const ready = page.getByTestId("ready-to-start");
  await expect(ready).toBeVisible({ timeout: 15_000 });
  const hand = ready
    .getByRole("list", { name: "Your hand", exact: true })
    .locator("[data-card-id]");
  await expect(hand).toHaveCount(4);
  const ids = await cardIds(hand);
  for (const id of opening.slice(2)) expect(ids).toContain(id);
  for (const id of opening.slice(0, 2)) expect(ids).not.toContain(id);
  await expect(ready).toContainText("First Player: Bot");
  await page.waitForTimeout(1_000);
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
  await expect(page.locator("header").getByText(/^Turn \d/)).toBeVisible();
});
