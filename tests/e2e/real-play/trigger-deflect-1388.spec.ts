import { expect } from "@playwright/test";
import {
  chainAction,
  endTurn,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

// Seed 4: the bot plays Pouty Poro (Deflect) on turn 1 and Bilgewater Tracker is in hand on turn 2.
const SEED = 4;

test("#1388: a play trigger targets as it goes on the chain and pays Deflect", async ({
  page,
  proof,
}) => {
  proof.seed = SEED;
  // With Auto resolve off (#1296) the response window stays on screen.
  await page.addInitScript(() =>
    window.localStorage.setItem("riftbound.autoResolveTriggers", "off"),
  );
  await startMatch(page, {
    deck: "tracker-deflect",
    opponent: "tracker-deflect-bot",
    seed: SEED,
    skipAnimation: true,
  });
  await endTurn(page);

  const runes = page
    .getByRole("region", { name: "You: Runes", includeHidden: true })
    .getByRole("heading", { includeHidden: true });
  const decision = page.getByTestId("decision");
  const poro = async () =>
    (await regionCards(page, "Bot's Base")).find((label) => label.startsWith("Pouty Poro")) ?? "";
  await expect.poll(poro).toContain("Deflect 1");
  await expect(runes).toHaveText("Runes · 4 ready · 0 exhausted");

  await playFromHand(page, "Bilgewater Tracker");
  await expect(decision).toContainText("Bilgewater Tracker: choose up to 2 targets");
  await expect(chainAction(page)).toBeDisabled();
  await proof.shot("1-target-asked-before-any-window");

  await page.getByRole("button", { name: /^Choose Pouty Poro/ }).click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(decision).toContainText("Pay 1 Power for Deflect?");
  await expect(runes).toHaveText("Runes · 1 ready · 3 exhausted");
  await proof.shot("2-deflect-asked");

  await page.getByRole("button", { name: "Yes", exact: true }).click();
  await expect(runes).toHaveText("Runes · 1 ready · 2 exhausted");
  proof.note("Runes on the table after Deflect: 4 before, 3 after (one recycled)");
  await expect(page.getByRole("list", { name: "Chain items" })).toContainText(
    "Targets: Pouty Poro",
  );
  expect(await poro()).not.toContain("damage");
  await proof.shot("3-target-on-the-chain");

  await passChain(page);
  await expect.poll(poro).toContain("1 damage");
  proof.note(`Pouty Poro after resolving: ${await poro()}`);
  await proof.shot("4-resolved");
});
