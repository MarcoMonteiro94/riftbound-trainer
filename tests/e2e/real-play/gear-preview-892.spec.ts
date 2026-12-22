import { expect, type Locator, type Page } from "@playwright/test";
import {
  answer,
  endTurn,
  equipPopover,
  playFromHand,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

/** A touch long press held past the preview threshold (500ms), then released. */
async function longPress(target: Locator) {
  const box = (await target.boundingBox())!;
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  // The open dialog inerts the table (#1068), so keep the element handle
  // instead of re-resolving a role locator for the finger lift.
  const handle = await target.elementHandle();
  if (handle === null) throw new Error("long press target disappeared");
  await handle.dispatchEvent("pointerdown", {
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    ...at,
  });
  await target.page().waitForTimeout(650);
  await handle.dispatchEvent("pointerup", { pointerType: "touch", pointerId: 7, ...at });
  await handle.dispose();
}

/** Seed 1, azir: play Clockwork Keeper (decline the optional effect), then Doran's Shield equipped. */
async function equipShieldToReadyKeeper(page: Page): Promise<Locator> {
  await playFromHand(page, "Clockwork Keeper");
  await answer(page, false);
  await endTurn(page);
  await playFromHand(page, "Doran's Shield");
  await equipPopover(page);
  const tag = page.locator("[data-attached-to]").first();
  await expect(tag).toBeVisible();
  return tag;
}

async function moveKeeperToAltar(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: /^Move Clockwork Keeper/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Altar to Unity" }).click();
  const pass = page.getByRole("button", { name: "Pass Focus" });
  if ((await pass.count()) > 0) await pass.click();
}

async function expectGearDialog(page: Page, proof?: { note: (text: string) => void }) {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAttribute("aria-label", "Doran's Shield, large preview");
  await expect(dialog.getByTestId("card-text")).toBeVisible();
  proof?.note(`Dialog opened: ${await dialog.getAttribute("aria-label")}`);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
}

// #892: an attached gear tag is a visible card: clicking or long-pressing it opens its
// large preview with the rules text, without selecting the host unit's Move.
test("attached gear tag opens its large preview without triggering Move", async ({
  page,
  proof,
  isMobile,
}) => {
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/892",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED, skipAnimation: true });
  const tag = await equipShieldToReadyKeeper(page);

  const move = page.getByRole("button", { name: /^Move Clockwork Keeper/ }).first();
  await expect(move).toBeVisible();
  const pointerEvents = () => tag.evaluate((el) => getComputedStyle(el).pointerEvents);
  // #1291: on the phone a unit that can Move takes the tap, tag included; a long press
  // on the tag still reaches the gear.
  if (isMobile) expect(await pointerEvents()).toBe("none");
  else expect(await pointerEvents()).not.toBe("none");
  proof.note(`Doran's Shield attached to Clockwork Keeper; tag pointer-events checked`);
  await proof.shot("1-shield-attached-ready");

  if (isMobile) {
    await longPress(tag);
    await expectGearDialog(page, proof);
    await expect(move).toHaveAttribute("aria-pressed", "false");
    await proof.shot("2-mobile-long-press-opened-and-closed");
  } else {
    const box = (await tag.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expectGearDialog(page, proof);
    await expect(move).toHaveAttribute("aria-pressed", "false");
    await proof.shot("2-desktop-click-opened-and-closed");
  }

  // The unit still moves (the tag's hit target did not take the Move click).
  await moveKeeperToAltar(page);
  const moved = page
    .getByRole("region", { name: "Battlefield Altar to Unity" })
    .getByRole("img", { name: /^Clockwork Keeper.*with Doran's Shield attached/ });
  await expect(moved).toBeVisible();
  await expect(tag).toHaveAttribute("data-attached-to", /.+/);
  expect(await tag.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("auto");

  // After the move the unit is exhausted (plain card): the tag still opens the preview.
  if (isMobile) {
    const hit = page.locator("[data-attached-hit]").first();
    const hitBox = (await hit.boundingBox())!;
    proof.note(`Mobile gear tag touch target: ${hitBox.width}x${hitBox.height}px`);
    expect(hitBox.height).toBeGreaterThanOrEqual(44);
    await longPress(tag);
  } else {
    const box = (await tag.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
  await expectGearDialog(page, proof);
  await proof.shot("3-moved-unit-tag-opened");
});
