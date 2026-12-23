import { expect, type Page } from "@playwright/test";
import {
  answer,
  chainAction,
  handCard,
  passChain,
  playFromHand,
  startMatch,
  turnNumber,
} from "../../../scripts/play/driver";
import { PIERCING_BOT_DECK, PIERCING_LIGHT_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 9;
const SHOTS = process.env.SHOTS_DIR;

async function shot(page: Page, name: string) {
  const size = page.viewportSize()!;
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${size.width}x${size.height}.png` });
}

/** Ends the turn, confirming the Legend's "ready up to 2 runes", and waits for the next one. */
async function passTurn(page: Page) {
  const before = await turnNumber(page);
  await expect(chainAction(page)).toHaveText(/^End Turn/);
  await expect(chainAction(page)).not.toHaveAttribute("data-locked", "true");
  await chainAction(page).click();
  const confirm = page.getByRole("button", { name: /^Confirm( Enter)?$/ });
  await expect(async () => {
    if (await confirm.isVisible()) await confirm.click();
    const action = (await chainAction(page).textContent({ timeout: 500 })) ?? "";
    const mine = await page
      .locator("header")
      .getByText(/Your turn · Main/)
      .isVisible();
    if (!mine && !action.startsWith("End Turn")) await chainAction(page).click({ timeout: 500 });
    expect(mine && (await turnNumber(page)) > before && action.startsWith("End Turn")).toBe(true);
  }).toPass({ timeout: 45_000 });
}

/** Marks a target in the open decision panel, or on the table when there is none. */
async function pick(page: Page, name: string) {
  const inPanel = page
    .getByTestId("decision")
    .getByRole("button", { name: new RegExp(`^${name}\\b`) });
  const onTable = page.getByRole("button", { name: new RegExp(`^Choose ${name}`) }).first();
  await expect(inPanel.or(onTable).first()).toBeAttached();
  if (await inPanel.isVisible()) await inPanel.click();
  else await onTable.click();
}

// #1407: as escolhas da execução repetida do [Repeat] são feitas ao jogar (820.2). Seed 9 traz
// Piercing Light e unidades baratas; tudo jogado da mão, sem estado montado.
test("Piercing Light chooses both executions before it goes on the Chain", async ({
  page,
  proof,
}) => {
  test.setTimeout(90_000);
  proof.seed = SEED;
  await page.addInitScript(() =>
    window.localStorage.setItem("riftbound.autoResolveTriggers", "off"),
  );
  await startMatch(page, {
    deck: PIERCING_LIGHT_DECK,
    opponent: PIERCING_BOT_DECK,
    seed: SEED,
    skipAnimation: true,
  });
  await playFromHand(page, "Traveling Merchant");
  await passTurn(page);
  await passTurn(page);
  await passTurn(page);

  // Turn 4: the bot's Crackshot Corsair holds Windswept Hillock; Deckhand takes the other one.
  await handCard(page, "Sneaky Deckhand").click();
  await page.getByRole("button", { name: "Play here: Trifarian War Camp" }).click();
  await page.getByRole("button", { name: "Pass Focus" }).click();
  await expect(chainAction(page)).toHaveText(/^End Turn/);

  await playFromHand(page, "Piercing Light");
  const decision = page.getByTestId("decision");
  await shot(page, "01-first-target");
  // The first choice is made on the table (one tap answers); the next ones open the panel.
  const confirm = page.getByRole("button", { name: /^Confirm( Enter)?$/ });
  await pick(page, "Crackshot Corsair");
  await expect(decision).not.toContainText("2nd execution");
  await pick(page, "Petty Officer");
  await confirm.click();
  await answer(page, true);
  // 2nd execution: like the first, its first target is one tap on the table.
  await expect(page.getByTestId("target-toast")).toContainText("(2nd execution)");
  await shot(page, "02-second-execution-table");
  await pick(page, "Crackshot Corsair");
  await expect(decision).toContainText("(2nd execution): choose up to 1 target");
  await expect(decision.getByTestId("objects-earlier")).toHaveText(
    "Already chosen: Crackshot Corsair, Petty Officer.",
  );
  await pick(page, "Garen - Commander");
  await shot(page, "02-second-execution");
  await confirm.click();

  // Both executions' targets are public on the Chain, before anyone answers it.
  const chain = page.locator('section[aria-label="Chain"]');
  await expect(chain.getByRole("list", { name: "Chain items", includeHidden: true })).toContainText(
    "1st: Crackshot Corsair, Petty Officer · 2nd: Crackshot Corsair, Garen - Commander",
  );
  const show = page.getByRole("button", { name: "Show chain" });
  const collapsible = await show.isVisible();
  if (collapsible) await show.click();
  await shot(page, "03-chain");
  if (collapsible) await page.getByRole("button", { name: "Hide chain" }).click();

  await passChain(page);
  const unit = (name: string) => page.getByRole("button", { name: new RegExp(`^View ${name},`) });
  await expect(unit("Petty Officer")).toHaveAccessibleName(/ 2 damage/);
  await expect(page.getByRole("button", { name: /Garen - Commander.* 2 damage/ })).toBeVisible();
  // 2 + 2: the 3 Might Corsair dies only if both executions reached it.
  await expect(page.getByTestId("turn-log")).toContainText("Crackshot Corsair died");
  await shot(page, "04-resolved");
  proof.note("Crackshot Corsair died (2 + 2); Petty Officer and Garen have 2 damage each.");
});
