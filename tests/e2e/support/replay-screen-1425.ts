import { expect, type Locator, type Page } from "@playwright/test";

export interface Score {
  readonly you: string;
  readonly opponent: string;
}

export function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Placar final do card de resultado: primeiro "You", depois o oponente. */
export async function resultScore(page: Page): Promise<Score> {
  const values = await page
    .getByTestId("game-result")
    .getByLabel("Final score")
    .locator("dd")
    .allTextContents();
  return { you: values[0]!.trim(), opponent: values[1]!.trim() };
}

async function openReplayLog(page: Page): Promise<void> {
  const log = page.getByTestId("replay-log");
  if (await log.isVisible().catch(() => false)) return;
  const toggle: Locator = page.getByRole("button", { name: "Match log", exact: true });
  if (await toggle.isVisible().catch(() => false)) await toggle.click();
  await expect(log).toBeVisible();
}

/** A tela do replay aberta, com a mesa, a linha do tempo, o registro e o placar final. */
export async function expectReplayScreen(page: Page, score: Score): Promise<void> {
  await expect(page.getByTestId("replay")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("replay-board")).toBeVisible();
  await expect(page.getByTestId("replay-timeline")).toBeVisible();
  await openReplayLog(page);
  await expect(page.getByTestId("replay-log")).toBeVisible();
  await page.keyboard.press("End");
  const result = page.getByTestId("replay-result");
  await expect(result).toBeVisible();
  await expect(result.getByTestId("replay-score-bottom")).toHaveText(score.you);
  await expect(result.getByTestId("replay-score-top")).toHaveText(score.opponent);
}

/** A seta "Back to matches" devolve a uma página real, nunca em branco. */
export async function backFromReplay(page: Page, path: "/play" | "/you"): Promise<void> {
  await page.locator('a[aria-label="Back to matches"]:visible').first().click();
  await expect(page).toHaveURL(new RegExp(`${escapeRe(path)}$`));
  if (path === "/play") {
    await expect(page.getByTestId("play-history")).toBeVisible();
    await expect(page.locator("main")).toHaveCount(1);
  } else {
    await expect(page.getByTestId("you")).toBeVisible();
    await expect(page.getByTestId("you")).toHaveAttribute("data-state", "ready", {
      timeout: 15_000,
    });
  }
}
