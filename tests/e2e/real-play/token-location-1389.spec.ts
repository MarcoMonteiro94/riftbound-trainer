import { mkdirSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";
import {
  answerChainWindow,
  chainAction,
  handCard,
  payAndPlay,
  playFromHand,
  startMatch,
} from "../../../scripts/play/driver";
import { PASSIVE_BOT_DECK, UP_FROM_THE_DEEP_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 5;

// #1389 (CR 355.2.a, 185.2.a): Up from the Deep prints no Location, so each Tentacle goes to the
// Base or to a battlefield you control. Seed 5: Pouty Poro conquers a battlefield, then one
// Tentacle is played there and the other to the Base.
test("Up from the Deep asks where each Tentacle goes", async ({ page, proof }) => {
  proof.seed = SEED;
  await startMatch(page, {
    deck: UP_FROM_THE_DEEP_DECK,
    opponent: PASSIVE_BOT_DECK,
    seed: SEED,
    skipAnimation: true,
  });
  await playFromHand(page, "Pouty Poro");
  // Annie readies up to 2 runes as the turn ends; the bot then plays its turn.
  await chainAction(page).click();
  await page.getByRole("button", { name: /^Confirm/ }).click();
  await expect(chainAction(page)).toHaveText("End Turn");
  await expect(page.locator("header").getByText(/Your turn · Main/)).toBeVisible();
  await page
    .getByRole("button", { name: /^Move Pouty Poro/ })
    .first()
    .click();
  const move = page.getByRole("button", { name: /^Move here: / }).first();
  const name = (await move.getAttribute("aria-label"))!.replace("Move here: ", "");
  await move.click();
  await page.getByRole("button", { name: "Pass Focus" }).click();

  await handCard(page, "Up from the Deep").click();
  await payAndPlay(page, "Up from the Deep");

  const battlefield = page.getByRole("region", { name: `Battlefield ${name}` });
  const base = page.getByRole("region", { name: "Your Base" });
  const tentacles = (region: Locator) =>
    region.getByRole("img", { name: /^Tentacle, unit,/, includeHidden: true });
  const there = page.getByRole("button", { name: `Play here: ${name}` });
  const home = page.getByRole("button", { name: /^Play here: .*Base/ });

  // The bot gets its priority; the question comes as the spell resolves.
  await expect
    .poll(async () => (await there.isVisible()) || !(await answerChainWindow(page)))
    .toBe(true);
  await expect(there).toBeVisible();
  await expect(home).toBeVisible();
  await shot(page, "1-first-tentacle");
  await proof.check("Where the first Tentacle goes", battlefield, {
    expected: `${name} and Base offered`,
    observed: "both Play here buttons",
  });
  await there.click();

  await expect(home).toBeVisible();
  await expect(there).toBeVisible();
  await shot(page, "2-second-tentacle");
  await home.click();

  await expect(tentacles(battlefield)).toHaveCount(1);
  await expect(tentacles(base)).toHaveCount(1);
  await expect(there).toBeHidden();
  proof.note(`1 Tentacle at ${name}, 1 in the Base`);
  await shot(page, "3-tentacles");
});

/** Keeps the screenshots of the choice outside the repo when asked (`SHOTS_DIR`). */
async function shot(page: Page, step: string): Promise<void> {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const { width, height } = page.viewportSize()!;
  await page.screenshot({ path: `${dir}/${step}-${width}x${height}.png`, scale: "css" });
}
