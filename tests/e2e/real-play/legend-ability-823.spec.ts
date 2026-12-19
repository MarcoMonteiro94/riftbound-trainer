import { expect, type Page } from "@playwright/test";
import { endTurn, regionCards, startMatch } from "../../../scripts/play/driver";
import { openMenu } from "../helpers";
import { VIKTOR_DECK } from "./decks";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 7;

async function openLog(page: Page): Promise<void> {
  await openMenu(page);
  const toggle = page.getByRole("button", { name: "Log", exact: true });
  if (await toggle.isVisible().catch(() => false)) await toggle.click();
  const log = page.getByTestId("turn-log");
  await expect(log).toBeVisible();
  for (let attempt = 0; attempt < 5; attempt++) {
    const earlier = page.getByRole("button", { name: "Show earlier turns" });
    if (!(await earlier.isVisible().catch(() => false))) return;
    await earlier.click().catch(() => {});
    await page.waitForTimeout(100);
  }
}

test("the bot activates Viktor's Legend ability and plays a Recruit token", async ({
  page,
  proof,
}) => {
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/823",
  });
  proof.seed = SEED;
  await startMatch(page, {
    deck: "annie",
    opponent: VIKTOR_DECK,
    seed: SEED,
    level: "normal",
    skipAnimation: true,
  });

  const botBase = page.getByRole("region", { name: "Bot's Base" });
  expect(
    (await regionCards(page, "Bot's Base")).filter((label) => label.startsWith("Recruit")),
  ).toEqual([]);
  await proof.shot("1-before-bot-turn");

  await endTurn(page);

  const recruit = botBase.getByRole("img", { name: /^Recruit/ });
  await expect(recruit).toBeVisible();
  const label =
    (await regionCards(page, "Bot's Base")).find((text) => text.startsWith("Recruit")) ?? "";
  proof.note(`Bot's Base after its turn: ${label}`);
  await proof.shot("2-bot-base-recruit");
  await proof.check("Recruit token in Bot's Base", recruit, {
    expected: "Recruit unit token played by Viktor - Herald of the Arcane's activated ability",
    observed: label,
    pad: 30,
  });

  await openLog(page);
  const abilityLine = page
    .getByTestId("turn-log")
    .getByText(/Bot used an ability of Viktor - Herald of the Arcane/)
    .first();
  await expect(abilityLine).toBeVisible();
  proof.note(`Log line: ${(await abilityLine.textContent())?.replace(/\s+/g, " ").trim() ?? ""}`);
  await proof.shot("3-log-legend-ability");
});
