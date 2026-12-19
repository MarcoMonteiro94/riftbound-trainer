import { expect, test } from "@playwright/test";

const annie = { legend: "Annie - Dark Child", champion: "Annie - Fiery" };

test("legend-select hides Legends with no Chosen Champion and keeps valid ones (#887)", async ({
  page,
}) => {
  await page.goto("/decks/new");
  const legendSelect = page.getByTestId("legend-select");
  await expect(legendSelect).toBeVisible();

  const options = await legendSelect.locator("option").allTextContents();
  expect(options).not.toContain("Singed - Mad Chemist");

  await legendSelect.selectOption(annie.legend);
  const championSelect = page.getByTestId("champion-select");
  await expect(championSelect).toBeEnabled();
  await championSelect.selectOption(annie.champion);
  await expect(championSelect).toHaveValue(annie.champion);
});
