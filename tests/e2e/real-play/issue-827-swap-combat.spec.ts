import { expect } from "@playwright/test";
import {
  answer,
  chooseTarget,
  endTurn,
  equipPopover,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// #827: Azir - Ascendant ([Action], [calm]: swap locations with a friendly unit, maybe
// attach its Equipment) activated during a Combat Showdown while Azir is the designated
// attacker. Seed 1 + the Azir deck: Clockwork Keeper and Doran's Shield are in the opening
// hand, Azir - Ascendant waits in the Champion Zone, and by turn 6 the bot's First Mate
// holds Altar to Unity. Moving Azir there opens the Combat Showdown; swapping him with the
// equipped Clockwork Keeper in the Base must not leave an orphan designation (no error
// boundary / ConservationError) and the board shows the two units at the swapped locations.
test("Azir - Ascendant swaps out of a Combat Showdown without an orphan designation", async ({
  page,
  proof,
}) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/827",
  });
  proof.seed = SEED;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });

  await startMatch(page, { deck: "azir", seed: SEED, skipAnimation: true });
  const base = page.getByRole("region", { name: "Your Base" });
  const altar = page.getByRole("region", { name: "Battlefield Altar to Unity" });
  const decision = page.getByTestId("decision");
  const keeperLabel = async () =>
    (await regionCards(page, "Your Base")).find((label) => label.startsWith("Clockwork Keeper")) ??
    "";
  const azirInBase = async () =>
    (await regionCards(page, "Your Base")).find((label) => label.startsWith("Azir - Ascendant")) ??
    "";
  const azirAtAltar = async () =>
    (await regionCards(page, "Battlefield Altar to Unity")).find((label) =>
      label.startsWith("Azir - Ascendant"),
    ) ?? "";

  // Turn 1: Clockwork Keeper in the Base.
  await playFromHand(page, "Clockwork Keeper");
  await answer(page, false); // skip the optional "Pay 2 Energy and 1 Calm Power" effect
  await expect.poll(keeperLabel).not.toBe("");
  await endTurn(page);

  // Turn 2: Doran's Shield attached to Clockwork Keeper (the only unit), so the swap's
  // "if it's equipped" branch asks its may-attach decision while the effect resolves.
  await playFromHand(page, "Doran's Shield");
  await equipPopover(page);
  await expect.poll(keeperLabel).toContain("with Doran's Shield attached");
  proof.note(`Turn 2 Base: ${await keeperLabel()}`);
  await proof.shot("1-shield-equipped");
  await endTurn(page);

  // Turn 4: Azir - Ascendant from the Champion Zone into the Base (cost 6).
  await endTurn(page);
  await page
    .getByRole("region", { name: "Your Champion Zone" })
    .getByRole("button", { name: /^Select Azir - Ascendant/ })
    .click({ force: true });
  await page.getByRole("button", { name: "Play here: Your Base" }).click();
  const autoPay = page.getByRole("button", { name: /Auto pay/ });
  if (await autoPay.isVisible().catch(() => false)) await autoPay.click();
  await expect.poll(azirInBase).not.toBe("");
  await endTurn(page);
  await endTurn(page);

  // Turn 6: the bot holds Altar to Unity with First Mate. Moving Azir there opens a Combat
  // Showdown with Azir as the designated Attacker.
  await expect
    .poll(async () =>
      (await regionCards(page, "Battlefield Altar to Unity")).some((label) =>
        label.startsWith("First Mate"),
      ),
    )
    .toBe(true);
  const beforeKeeper = await keeperLabel();
  proof.note(`Before swap — Base: ${beforeKeeper}`);
  await page
    .getByRole("button", { name: /^Move Azir - Ascendant/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Altar to Unity" }).click();
  await expect.poll(azirAtAltar).toContain("6 Might");
  await expect.poll(() => page.getByTestId("chain-action").textContent()).toMatch(/Pass|Resolve/);
  proof.note(`Combat Showdown opened — Altar to Unity: ${await azirAtAltar()}`);
  await proof.shot("2-combat-showdown");

  // Activate Azir - Ascendant's [Action] ability and choose the equipped Clockwork Keeper.
  const abilities = page.getByRole("button", { name: /^Abilities of Azir - Ascendant/ }).first();
  await abilities.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /^Activate: Action/ }).click();
  await expect(decision).toContainText("choose a target");
  await chooseTarget(page, "Clockwork Keeper");

  // Passing Priority resolves the swap; the effect pauses on the may-attach prompt. On main
  // this step threw ConservationError (orphan designation) and the screen went to the error
  // boundary; here the decision renders and the board already shows the swapped locations.
  await page.getByTestId("chain-action").click();
  await expect(page.getByRole("button", { name: "Yes", exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await expect.poll(azirInBase).toContain("Azir - Ascendant");
  await expect.poll(azirAtAltar).toBe("");
  await expect
    .poll(async () =>
      (await regionCards(page, "Battlefield Altar to Unity")).some(
        (label) =>
          label.startsWith("Clockwork Keeper") && label.includes("with Doran's Shield attached"),
      ),
    )
    .toBe(true);
  proof.note(`After swap (before Yes) — Base: ${await azirInBase()}`);
  proof.note(
    `After swap (before Yes) — Altar to Unity: ${(await regionCards(page, "Battlefield Altar to Unity")).join(" | ")}`,
  );
  await proof.shot("3-swapped-pending-may-attach");

  // Yes attaches the Equipment from Clockwork Keeper to Azir: Azir is back in the Base with
  // Doran's Shield attached, Clockwork Keeper is at Altar to Unity without it.
  await answer(page, true);
  await expect.poll(azirInBase).toContain("with Doran's Shield attached");
  const afterAzir = await azirInBase();
  const afterKeeper =
    (await regionCards(page, "Battlefield Altar to Unity")).find((label) =>
      label.startsWith("Clockwork Keeper"),
    ) ?? "";
  const altarAfter = (await regionCards(page, "Battlefield Altar to Unity")).join(" | ");
  proof.note(`After swap — Base: ${afterAzir}`);
  proof.note(`After swap — Altar to Unity: ${altarAfter}`);
  expect(await keeperLabel()).toBe("");
  expect(await azirInBase()).toContain("7 Might");
  expect(afterKeeper).toContain("2 Might");
  expect(afterKeeper).not.toContain("Doran's Shield attached");
  expect(await azirAtAltar()).toBe("");

  await proof.check(
    "Azir - Ascendant back in the Base after the swap",
    base.getByRole("img", { name: /^Azir - Ascendant/ }),
    {
      expected: "Azir - Ascendant … 7 Might … with Doran's Shield attached",
      observed: afterAzir,
    },
  );
  await proof.check(
    "Clockwork Keeper at Altar to Unity after the swap",
    altar.getByRole("img", { name: /^Clockwork Keeper/ }),
    {
      expected: "Clockwork Keeper … at Altar to Unity, without Doran's Shield attached",
      observed: afterKeeper,
    },
  );
  await proof.shot("4-after-swap-and-attach");

  // The bot now has several units at Altar to Unity; assign the attacker's Combat damage,
  // pass Priority and the Combat Showdown closes as the match continues in the Main Phase.
  const action = page.getByTestId("chain-action");
  const autoAssign = page.getByRole("button", { name: "Auto-assign", exact: true });
  for (let step = 0; step < 60; step++) {
    if (
      (await decision.innerText().catch(() => "")).includes("No decision pending.") &&
      (await action.textContent().catch(() => "")) === "End Turn"
    ) {
      break;
    }
    if (await autoAssign.isVisible().catch(() => false)) {
      await autoAssign.click();
      await page.getByRole("button", { name: "Confirm damage", exact: true }).click();
      await page.waitForTimeout(80);
      continue;
    }
    const passFocus = page.getByRole("button", { name: "Pass Focus", exact: true });
    if (await passFocus.isVisible().catch(() => false)) {
      await passFocus.click();
      await page.waitForTimeout(80);
      continue;
    }
    const text = (await action.textContent().catch(() => "")) ?? "";
    if (text !== "" && text !== "End Turn" && (await action.isEnabled().catch(() => false))) {
      await action.click();
      await page.waitForTimeout(80);
      continue;
    }
    await page.waitForTimeout(100);
  }
  await expect(decision).toContainText("No decision pending.");
  await expect(page.getByTestId("chain-action")).toHaveText("End Turn");
  proof.note(
    `After resolving the Combat — turn ${await page
      .locator("header")
      .getByText(/^Turn \d/)
      .first()
      .textContent()}; chain action End Turn`,
  );
  await proof.shot("5-back-to-main");

  expect(errors).toEqual([]);
});
