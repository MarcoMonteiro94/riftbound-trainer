import { expect, type Page } from "@playwright/test";
import {
  answer,
  chainAction,
  handCard,
  passChain,
  playFromHand,
  startMatch,
} from "../../../scripts/play/driver";
import { PIERCING_BOT_DECK, PIERCING_LIGHT_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 619;
const SHOTS = process.env.SHOTS_DIR;

async function shot(page: Page, name: string) {
  const size = page.viewportSize()!;
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${size.width}x${size.height}.png` });
}

/**
 * Ends the turn of the seat on screen, confirming the Legend's "ready up to 2 runes", and waits
 * until the screen hands the Main Phase to `next` (its plate reads "Your turn").
 */
async function passTurn(page: Page, next: "Player 1" | "Player 2") {
  await expect(chainAction(page)).toHaveText(/^End Turn/);
  await expect(chainAction(page)).not.toHaveAttribute("data-locked", "true");
  await chainAction(page).click();
  const confirm = page.getByRole("button", { name: /^Confirm( Enter)?$/ });
  await expect(async () => {
    if (await confirm.isVisible()) await confirm.click();
    const action = (await chainAction(page).textContent({ timeout: 500 })) ?? "";
    if (!action.startsWith("End Turn")) await chainAction(page).click({ timeout: 500 });
    await expect(
      page.getByRole("group", { name: new RegExp(`^You: ${next},.*Your turn`) }),
    ).toBeVisible({ timeout: 500 });
    expect(action.startsWith("End Turn")).toBe(true);
  }).toPass({ timeout: 45_000 });
}

/** Moves a ready unit to an empty battlefield: a Showdown opens and both seats pass Focus. */
async function conquer(page: Page, unit: string, battlefield: string) {
  await page
    .getByRole("button", { name: new RegExp(`^Move ${unit},`) })
    .first()
    .click();
  await page.getByRole("button", { name: `Move here: ${battlefield}` }).click();
  const passFocus = page.getByRole("button", { name: "Pass Focus", exact: true });
  await passFocus.click();
  await passFocus.click();
  await expect(chainAction(page)).toHaveText(/^End Turn/);
}

/** Plays a unit from the hand into the Base when a held battlefield is also offered. */
async function playToBase(page: Page, name: string) {
  await handCard(page, name).click();
  await page.getByRole("button", { name: "Play here: Your Base" }).click();
  await expect(
    page
      .getByRole("region", { name: "Your Base" })
      .getByRole("img", { name: new RegExp(`^${name},`) }),
  ).toHaveCount(1);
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

// #1407: as escolhas da execução repetida do [Repeat] são feitas ao jogar (820.2). Hot-seat: o
// teste joga os dois assentos da mão, sem estado montado; a seed só dá as cartas às duas mãos.
test("Piercing Light chooses both executions before it goes on the Chain", async ({
  page,
  proof,
}) => {
  test.setTimeout(150_000);
  proof.seed = SEED;
  await page.addInitScript(() =>
    window.localStorage.setItem("riftbound.autoResolveTriggers", "off"),
  );
  await startMatch(page, {
    deck: PIERCING_LIGHT_DECK,
    opponent: PIERCING_BOT_DECK,
    seed: SEED,
    hotSeat: true,
  });
  await passTurn(page, "Player 2");

  // Player 2 puts Crackshot Corsair on Windswept Hillock, Petty Officer on Trifarian War Camp and
  // Garen - Commander in its Base, so the first target of each execution is a real choice.
  // Player 1 only ends the turns.
  await playFromHand(page, "Crackshot Corsair");
  await passTurn(page, "Player 1");
  await passTurn(page, "Player 2");
  await conquer(page, "Crackshot Corsair", "Windswept Hillock");
  await playToBase(page, "Petty Officer");
  await passTurn(page, "Player 1");
  await passTurn(page, "Player 2");
  await conquer(page, "Petty Officer", "Trifarian War Camp");
  await page
    .getByRole("region", { name: "Your Champion Zone" })
    .getByRole("button", { name: /^Select Garen - Commander/ })
    .click();
  await page.getByRole("button", { name: "Play here: Your Base" }).click();
  await passTurn(page, "Player 1");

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
