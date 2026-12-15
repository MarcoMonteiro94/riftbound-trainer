import { expect, test, type Page } from "@playwright/test";

// The viewer is p2 in the "champion-ready" scenario: 3 ready Mind runes and the
// Chosen Champion b-champion (cost 2 and [Mind]) in the Champion Zone.
const runes = (page: Page) => page.getByRole("region", { name: /: Runes$/ }).last();
const base = (page: Page) => page.getByRole("region", { name: "Your Base" });
const championZone = (page: Page) => page.getByRole("region", { name: "Your Champion Zone" });

test("plays the Chosen Champion from the Champion Zone to the Base", async ({ page }) => {
  await page.goto("/practice?scenario=champion-ready");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(runes(page)).toContainText("3 ready · 0 exhausted");
  const champion = championZone(page).getByRole("button", { name: /^Select b-champion/ });
  await expect(champion).toBeEnabled();
  await champion.click({ force: true });
  await expect(page.getByRole("status")).toContainText(
    "b-champion: choose a highlighted location to play.",
  );
  await page.getByRole("button", { name: "Play here: Your Base" }).click();
  await expect(base(page).getByRole("img", { name: /^b-champion/ })).toHaveCount(1);
  await expect(championZone(page)).toContainText("Empty");
});

test("the Chosen Champion explains the cost reason when the runes can't pay it", async ({
  page,
}) => {
  await page.goto("/practice?scenario=main-phase");
  await expect(page.getByTestId("match-table")).toBeVisible();
  const champion = championZone(page).getByRole("button", { name: /^Select a-champion/ });
  await expect(champion).toHaveAttribute("aria-disabled", "true");
  await expect(champion).toHaveAccessibleDescription("Insufficient runes");
  await expect(championZone(page).getByText(/^Can't play:/)).toHaveText(
    "Can't play: Insufficient runes",
  );
  await champion.click({ force: true });
  await expect(page.getByTestId("card-detail")).toContainText("Insufficient runes");
});
