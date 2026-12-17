import { expect, test, type Page } from "@playwright/test";
import { openSetup, toggleSetup } from "./helpers";

// Bot difficulty (#134): pick a level before the match (and on the rematch),
// kept in localStorage and `?level=`, and the worker's budget per level.

const table = (page: Page) => page.getByTestId("match-table");
const header = (page: Page) => page.locator("header");
const levelChip = (page: Page) => page.getByTestId("match-level");
const difficulty = (page: Page) => page.getByRole("group", { name: "Bot difficulty" });

/** Keeps the opening hand and starts the game if it is the human who goes first. */
async function startMatch(page: Page) {
  const keep = page.getByRole("button", { name: "Keep hand" });
  const start = page.getByRole("button", { name: "Start game" });
  const turn = header(page).getByText(/^Turn \d/);
  if (await keep.isVisible().catch(() => false)) await keep.click();
  await expect(start.or(turn)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(turn).toBeVisible();
}

test("choosing Hard shows the level on the table and in the URL, and a reload keeps it", async ({
  page,
}) => {
  await page.goto("/practice?seed=1&vs=bot&setup=auto");
  await openSetup(page);
  await difficulty(page).getByRole("button", { name: "Hard" }).click();
  await expect(page).toHaveURL(/[?&]level=dificil(&|$)/);
  await expect(levelChip(page)).toContainText("Hard");
  await openSetup(page);
  await expect(difficulty(page).getByRole("button", { name: "Hard" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await toggleSetup(page);
  await startMatch(page);
  await expect(levelChip(page)).toContainText("Hard");
  await expect(page).toHaveURL(/[?&]level=dificil(&|$)/);

  await page.reload();
  await expect(table(page)).toBeVisible();
  await expect(page).toHaveURL(/[?&]level=dificil(&|$)/);
  await expect(levelChip(page)).toContainText("Hard");
  await openSetup(page);
  await expect(difficulty(page).getByRole("button", { name: "Hard" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("the chosen level is remembered in localStorage for the next match", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=bot&setup=auto");
  await openSetup(page);
  await difficulty(page).getByRole("button", { name: "Master" }).click();
  await expect(page).toHaveURL(/[?&]level=mestre(&|$)/);
  await page.goto("/practice?seed=2&vs=bot&setup=auto");
  await openSetup(page);
  await expect(levelChip(page)).toContainText("Master");
  await expect(difficulty(page).getByRole("button", { name: "Master" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await page.evaluate(() => localStorage.getItem("riftbound.botLevel"))).toBe("mestre");
});

for (const level of ["facil", "dificil"] as const) {
  test(`the ${level} bot finishes its turn in under 10 s on the synthetic decks`, async ({
    page,
  }) => {
    await page.goto(`/practice?scenario=opponent-turn&vs=bot&level=${level}`);
    await expect(table(page)).toBeVisible();
    await expect(levelChip(page)).toBeVisible();
    const started = Date.now();
    await expect(header(page).getByText(/Your turn · Main/)).toBeVisible({
      timeout: 12_000,
    });
    expect(Date.now() - started).toBeLessThan(10_000);
  });
}
