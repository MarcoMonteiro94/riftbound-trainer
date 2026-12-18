import { expect, type Page, type TestInfo } from "@playwright/test";
import {
  endTurn,
  mightOf,
  passChain,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);
test.setTimeout(60_000);

const SEED = 6;

const runesRegion = (page: Page) => page.getByRole("region", { name: "You: Runes" });
const runesText = async (page: Page): Promise<string> =>
  ((await runesRegion(page).getByRole("heading").textContent()) ?? "").replace(/\s+/g, " ").trim();
const baseOf = (page: Page) => page.getByRole("region", { name: "Your Base" });
const unitLabel = async (page: Page, name: string): Promise<string> =>
  (await regionCards(page, "Your Base")).find((label) => label.startsWith(name)) ?? "";
const weaponmasterOption = (page: Page, testInfo: TestInfo) =>
  testInfo.project.name === "desktop"
    ? page
        .getByTestId("decision")
        .getByRole("button", { name: /B\.F\. Sword \(in your Base, unequipped\)/ })
    : page.getByRole("button", { name: /^Choose B\.F\. Sword/ });

async function expectWeaponmasterPrompt(page: Page, testInfo: TestInfo): Promise<void> {
  if (testInfo.project.name === "desktop") {
    await expect(page.getByTestId("decision")).toContainText(
      "Veteran Poro (Weaponmaster): attach up to 1 Equipment",
    );
  } else {
    await expect(weaponmasterOption(page, testInfo)).toBeVisible();
  }
}

async function pickEquipment(page: Page, testInfo: TestInfo): Promise<void> {
  await weaponmasterOption(page, testInfo).click();
  if (testInfo.project.name !== "desktop") {
    // On the phone the up-to-1 choice keeps its sheet folded (and the target
    // toast covers its header): open the sheet to reach Confirm.
    const show = page.getByRole("button", { name: "Show decision" });
    if (await show.isVisible().catch(() => false)) {
      await show.evaluate((el) => (el as HTMLElement).click());
    }
  }
  await page.getByTestId("decision").getByRole("button", { name: "Confirm", exact: true }).click();
  await passChain(page);
}

// #837 / 821.1.c: Weaponmaster pays the Equip cost reduced by [A] — one Power of
// any domain. Seed 6 + weaponmaster-reduction (Garen, Body/Order): turn 2 plays
// B.F. Sword (cost 4, Equip [order]); turn 3 has Nazuman Ntofo (1), Veteran Poro
// (Weaponmaster, 2) and Vanguard Sergeant (4). Everything is played from the hand
// against the bot, with no injected state.

test("Weaponmaster attaches B.F. Sword without spending a Rune (Equip [order] reduced by one Power)", async ({
  page,
  proof,
}, testInfo) => {
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/837",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "weaponmaster-reduction", seed: SEED, skipAnimation: true });

  await endTurn(page);
  await playFromHand(page, "B.F. Sword");
  await expect(baseOf(page).getByRole("img", { name: /^B\.F\. Sword, gear/ })).toBeVisible();
  await endTurn(page);

  await playFromHand(page, "Nazuman Ntofo");
  await playFromHand(page, "Veteran Poro");

  await expectWeaponmasterPrompt(page, testInfo);
  const poroBefore = mightOf(await unitLabel(page, "Veteran Poro"));
  const before = await runesText(page);
  proof.note(`Runes before the Weaponmaster Equip: ${before}`);
  await proof.shot("1-weaponmaster-prompt");

  await pickEquipment(page, testInfo);

  const after = await runesText(page);
  const withSword = await unitLabel(page, "Veteran Poro");
  proof.note(`Runes after the Weaponmaster Equip: ${after}`);
  proof.note(`Veteran Poro after the Equip: ${withSword}`);
  await proof.check("Runes after the reduced Equip", runesRegion(page), {
    expected: `${before} (no Rune paid for Equip [order])`,
    observed: after,
  });
  expect(after).toBe(before);
  expect(withSword).toContain("with B.F. Sword attached");
  // B.F. Sword prints +3 Might: Veteran Poro goes from 2 to 5.
  expect(mightOf(await unitLabel(page, "Veteran Poro"))).toBe((poroBefore ?? 0) + 3);
  await proof.shot("2-after-weaponmaster");
});

test("Weaponmaster still offers B.F. Sword when only the reduction makes it payable", async ({
  page,
  proof,
}, testInfo) => {
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/837",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "weaponmaster-reduction", seed: SEED, skipAnimation: true });

  await endTurn(page);
  await playFromHand(page, "B.F. Sword");
  await expect(baseOf(page).getByRole("img", { name: /^B\.F\. Sword, gear/ })).toBeVisible();
  await endTurn(page);

  // Vanguard Sergeant (4) + Veteran Poro (2) spend all 6 ready Runes: the full
  // Equip [order] of B.F. Sword cannot be paid, only the reduced cost (0).
  await playFromHand(page, "Vanguard Sergeant");
  await playFromHand(page, "Veteran Poro");
  const before = await runesText(page);
  proof.note(`Ready Runes when Veteran Poro resolves: ${before}`);
  expect(before).toContain("0 ready");

  await expectWeaponmasterPrompt(page, testInfo);
  await proof.shot("1-zero-runes-prompt");

  await pickEquipment(page, testInfo);

  const withSword = await unitLabel(page, "Veteran Poro");
  proof.note(`Veteran Poro after the free Weaponmaster Equip: ${withSword}`);
  await proof.check(
    "Veteran Poro in the Base",
    baseOf(page).getByRole("img", { name: /^Veteran Poro/ }),
    {
      expected: "Veteran Poro … with B.F. Sword attached (Equip cost 0 with 0 ready Runes)",
      observed: withSword,
    },
  );
  expect(withSword).toContain("with B.F. Sword attached");
  expect(await runesText(page)).toBe(before);
  await proof.shot("2-attached-at-zero-runes");
});
