import { expect } from "@playwright/test";
import {
  endTurn,
  handLabels,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

/** The count of draw entries ("You drew …") in the turn log for the player. */
async function drawLines(page: import("@playwright/test").Page): Promise<number> {
  return page.getByText(/You drew /).count();
}

/**
 * Seed 47 + the Vi deck: the opening hand holds Pouty Poro (2 Might) and Hextech Gauntlets.
 * Turn 1 plays Pouty Poro; turn 2 plays Hextech Gauntlets; turn 3 equips it (+3 Might → 5) and
 * moves Pouty Poro onto the bot's Daring Poro at Trifarian War Camp (the battlefield gives +1
 * Might to both: 6 into 3). 3 excess damage, so conquering draws 1: hand +1 and a new "You drew
 * …" line.
 */
test("Hextech Gauntlets draws 1 when the equipped unit conquers with 3+ excess damage", async ({
  page,
  proof,
}) => {
  test.setTimeout(90_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/832",
  });
  proof.seed = 47;
  await startMatch(page, { deck: "hextech", seed: 47 });
  await playFromHand(page, "Pouty Poro");
  await endTurn(page);
  await playFromHand(page, "Hextech Gauntlets");
  await endTurn(page);

  const base = page.getByRole("region", { name: "Your Base" });
  await base
    .getByRole("button", { name: /Hextech Gauntlets/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Equip", exact: true }).click();
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("Pouty Poro, unit, cost 2, 5 Might");
  proof.note(
    `Pouty Poro at Base after Equip: ${(await regionCards(page, "Your Base")).join(" | ")}`,
  );
  await proof.shot("1-gauntlets-attached");

  const handBefore = (await handLabels(page)).length;
  const drawsBefore = await drawLines(page);
  proof.note(`Hand before combat: ${handBefore} cards; "You drew" log lines: ${drawsBefore}`);

  await page
    .getByRole("button", { name: /^Move Pouty Poro/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Trifarian War Camp" }).click();
  await page.getByRole("button", { name: "Pass Focus" }).click();
  await expect(page.getByText(/You conquered Trifarian War Camp/).first()).toBeAttached();
  // Both Vi (optional ready) and Hextech Gauntlets trigger on 3+ excess damage: order them,
  // then decline Vi's optional ability; the mandatory draw resolves.
  const confirmOrder = page.getByRole("button", { name: "Confirm order" });
  const hadOrder = await confirmOrder
    .waitFor({ state: "visible", timeout: 1500 })
    .then(() => true)
    .catch(() => false);
  if (hadOrder) {
    await confirmOrder.click();
    await page.getByRole("button", { name: "No", exact: true }).click();
  }
  await passChain(page);
  await expect
    .poll(() => handLabels(page).then((cards) => cards.length), { timeout: 4000 })
    .toBe(handBefore + 1);
  await expect.poll(() => drawLines(page), { timeout: 4000 }).toBe(drawsBefore + 1);

  const handAfter = (await handLabels(page)).length;
  const drawsAfter = await drawLines(page);
  proof.note(
    `Hand after conquering with 3 excess damage: ${handAfter} cards; "You drew" log lines: ${drawsAfter}`,
  );
  await proof.check(
    "Hand + draw log after 3+ excess damage",
    page.getByRole("region", { name: "Your hand" }),
    {
      expected: `${handBefore + 1} cards in hand and ${drawsBefore + 1} "You drew" lines`,
      observed: `${handAfter} cards in hand and ${drawsAfter} "You drew" lines`,
      pad: 20,
    },
  );
  await proof.shot("2-after-conquer-excess-3");
  expect(handAfter).toBe(handBefore + 1);
  expect(drawsAfter).toBe(drawsBefore + 1);
});

/**
 * Seed 31 + the Vi deck: same opening hand and steps, but the bot's single defender at
 * Vilemaw's Lair is First Mate (3 Might). Pouty Poro (5 Might) assigns 5 into it: 2 excess,
 * below the printed 3, so conquering draws nothing: hand stays the same and no new log line.
 */
test("Hextech Gauntlets does not draw when conquering with less than 3 excess damage", async ({
  page,
  proof,
}) => {
  test.setTimeout(90_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/832",
  });
  proof.seed = 31;
  await startMatch(page, { deck: "hextech", seed: 31 });
  await playFromHand(page, "Pouty Poro");
  await endTurn(page);
  await playFromHand(page, "Hextech Gauntlets");
  await endTurn(page);

  const base = page.getByRole("region", { name: "Your Base" });
  await base
    .getByRole("button", { name: /Hextech Gauntlets/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Equip", exact: true }).click();
  await expect
    .poll(async () => (await regionCards(page, "Your Base")).join(" | "))
    .toContain("Pouty Poro, unit, cost 2, 5 Might");
  proof.note(
    `Pouty Poro at Base after Equip: ${(await regionCards(page, "Your Base")).join(" | ")}`,
  );

  const handBefore = (await handLabels(page)).length;
  const drawsBefore = await drawLines(page);
  proof.note(`Hand before combat: ${handBefore} cards; "You drew" log lines: ${drawsBefore}`);

  await page
    .getByRole("button", { name: /^Move Pouty Poro/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Vilemaw's Lair" }).click();
  await page.getByRole("button", { name: "Pass Focus" }).click();
  await expect(page.getByText(/You conquered Vilemaw's Lair/).first()).toBeAttached();
  await passChain(page);

  const handAfter = (await handLabels(page)).length;
  const drawsAfter = await drawLines(page);
  proof.note(
    `Hand after conquering with 2 excess damage: ${handAfter} cards; "You drew" log lines: ${drawsAfter}`,
  );
  await proof.check(
    "No draw with less than 3 excess damage",
    page.getByRole("region", { name: "Your hand" }),
    {
      expected: `${handBefore} cards in hand and ${drawsBefore} "You drew" lines`,
      observed: `${handAfter} cards in hand and ${drawsAfter} "You drew" lines`,
      pad: 20,
    },
  );
  expect(handAfter).toBe(handBefore);
  expect(drawsAfter).toBe(drawsBefore);
});
