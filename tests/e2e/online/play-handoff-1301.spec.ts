/**
 * #1301: Online e Friend saem do /play com deck e modo prontos. "Find Casual match" já chega
 * no /online buscando, e "Create a room" já abre a sala, sem um segundo toque.
 */

import { expect, test } from "@playwright/test";
import { chooseDeck, chooseMode, openPlay } from "../support/play";
import { newAuthedContext, startOnlineFixture, type OnlineFixture } from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

test("Find Casual match on /play starts the search on arrival and pairs two players", async ({
  browser,
}) => {
  const contexts = [await newAuthedContext(browser), await newAuthedContext(browser)];
  const [pageA, pageB] = await Promise.all(contexts.map((context) => context.newPage()));

  await openPlay(pageA!);
  await chooseDeck(pageA!, "garen");
  await pageA!.getByRole("button", { name: "Find Casual match" }).click();
  await expect(pageA!).toHaveURL(/\/online$/);
  await expect(pageA!.getByTestId("queue-status")).toHaveText("Searching for a Casual opponent…");

  await openPlay(pageB!);
  await pageB!.getByRole("button", { name: "Find Casual match" }).click();
  for (const page of [pageA!, pageB!]) {
    await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{8}$/);
  }

  await Promise.all(contexts.map((context) => context.close()));
});

test("Create a room on /play opens the room with the chosen deck", async ({ browser }) => {
  const context = await newAuthedContext(browser);
  const page = await context.newPage();

  await openPlay(page);
  await chooseDeck(page, "garen");
  await chooseMode(page, "Friend");
  await page.getByRole("button", { name: "Create a room" }).click();
  await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{8}$/);
  await expect(page.getByTestId("online-room-code")).toBeVisible();
  await expect(page.locator("main")).toContainText("Garen – Might of Demacia");

  await context.close();
});
