import { expect } from "@playwright/test";
import { endTurn, handCard, mightOf, regionCards, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 8;

const stubbornAtBase = async (page: Parameters<typeof regionCards>[0]): Promise<string[]> =>
  (await regionCards(page, "Your Base")).filter((label) => label.startsWith("Annie - Stubborn"));

// #1443: Choose runes on a Power cost with `c0` visible (seed 8, turn 3): the rune
// choice must not crash the board. Swap the recycled rune (Chaos <-> Fury), see the
// cost covered again and play Annie - Stubborn; the unit enters the Base and the
// match moves on to the next turn.
test("Choose runes pays Annie - Stubborn with Power and the match continues", async ({
  page,
  proof,
}) => {
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1443",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "annie", seed: SEED });
  await endTurn(page);
  await expect(handCard(page, "Annie - Stubborn")).toBeVisible();
  expect(await stubbornAtBase(page)).toEqual([]);
  proof.note("Before: Annie - Stubborn is in hand; Your Base has none");
  await proof.shot("1-before-choose-runes");

  await handCard(page, "Annie - Stubborn").click();
  const choose = page.getByRole("button", { name: "Choose runes" });
  await expect(choose).toBeVisible();
  await choose.click();

  const runes = page.getByRole("region", { name: /: Runes$/ }).last();
  await expect(runes).toHaveAttribute("data-paying", "true");
  const confirm = page.getByRole("button", { name: "Confirm play" });
  await expect(confirm).toBeEnabled();
  const action = page.getByTestId("play-action");
  await expect(action.getByRole("status")).toContainText("Cost covered");

  // Swap a rune in the payment: add a Fury recycle, drop the Chaos recycle (Power
  // uncovered), then restore the Chaos recycle and drop the extra Fury one.
  const chaosRecycle = runes.getByRole("button", { name: /^Recycle Chaos Rune/ });
  const furyRecycle = runes.getByRole("button", { name: /^Recycle Fury Rune/ }).first();
  await expect(chaosRecycle).toHaveAttribute("aria-pressed", "true");
  await furyRecycle.click();
  await expect(furyRecycle).toHaveAttribute("aria-pressed", "true");
  await expect(confirm).toBeEnabled();
  await chaosRecycle.click();
  await expect(confirm).toBeDisabled();
  await expect(action.getByRole("status")).toContainText("Choose runes");
  await chaosRecycle.click();
  await furyRecycle.click();
  await expect(furyRecycle).toHaveAttribute("aria-pressed", "false");
  await expect(confirm).toBeEnabled();
  await expect(action.getByRole("status")).toContainText("Cost covered");

  await confirm.click();
  await expect.poll(async () => (await stubbornAtBase(page)).length, { timeout: 20_000 }).toBe(1);
  const label = (await stubbornAtBase(page))[0]!;
  const might = mightOf(label);
  expect(might).toBe(3);
  proof.note(`After: Annie - Stubborn in Your Base with ${might} Might (${label})`);
  await proof.shot("2-after-play");

  // The match keeps going: ending the turn asks Annie - Dark Child's end-of-turn
  // decision using the three runes exhausted for the payment.
  await expect(page.getByTestId("chain-action")).toHaveText("End Turn");
  await page.getByTestId("chain-action").click();
  const decision = page.getByTestId("decision");
  await expect(decision).toContainText("Annie - Dark Child: ready up to 2 runes");
  proof.note("After: End Turn reached Annie - Dark Child's rune decision");
});
