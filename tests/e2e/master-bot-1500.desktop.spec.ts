import { expect, test, type Page } from "@playwright/test";

// #1500: o Master do Play vs Bot planeja o turno no worker. Uma partida inteira
// pela UI contra ele (o humano só passa os turnos): o bot joga cartas, move e
// vence, sem erro. A força é medida na arena (docs/ai-levels.md).

const action = (page: Page) => page.getByTestId("chain-action");
const header = (page: Page) => page.locator("header");
const botLines = (page: Page) => page.locator('[data-testid="turn-log"] [data-seat="p2"]');

test("a whole match against the Master: the bot plays from its worker and wins", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(worker.url()));

  await page.goto("/practice?seed=1&vs=bot&level=mestre&setup=auto");
  await expect(page.getByTestId("match-level")).toContainText("Master");
  await page.getByRole("button", { name: "Keep hand" }).click();
  const start = page.getByRole("button", { name: "Start game" });
  const turn = header(page).getByText(/^Turn \d/);
  await expect(start.or(turn)).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(turn).toBeVisible();
  await page.getByLabel("Skip animation").check();

  const result = page.getByTestId("game-result");
  const decision = page.getByTestId("decision");
  let played = false;
  for (let i = 0; i < 600 && !(await result.isVisible()); i++) {
    if (!played)
      played =
        (await botLines(page)
          .filter({ hasText: /played/ })
          .count()) > 0;
    const next = action(page);
    if (await next.isEnabled()) await next.click({ timeout: 2_000 }).catch(() => {});
    else if ((await decision.getByRole("button").count()) > 0)
      await decision
        .getByRole("button")
        .first()
        .click({ timeout: 2_000 })
        .catch(() => {});
    else await page.waitForTimeout(200);
  }
  await expect(result).toContainText("Bot wins");
  expect(played).toBe(true);
  expect(workers.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
