import { expect } from "@playwright/test";
import {
  answer,
  endTurn,
  playFromHand,
  regionCards,
  startMatch,
} from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// #891: on desktop a ready unit opens the Move action popover; it offers View card like
// the Play popover, opening the large dialog with readable rules text. Esc closes it and
// returns focus, hover still previews the card, and a destination still moves the unit.
test("Move action on a ready unit offers View card with the rules text, Esc returns focus and Move still works", async ({
  page,
  proof,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop board popover");
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/891",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED });

  await playFromHand(page, "Clockwork Keeper");
  await answer(page, false);
  const keeper = async () =>
    (await regionCards(page, "Your Base")).find((l) => l.startsWith("Clockwork Keeper")) ?? "";
  await expect.poll(keeper).not.toBe("");
  await endTurn(page);
  const keeperLabel = await keeper();
  expect(keeperLabel).toContain("Clockwork Keeper");
  expect(keeperLabel).not.toContain("exhausted");
  proof.note(`Clockwork Keeper ready in Base: ${keeperLabel}`);

  const move = page.getByRole("button", { name: /^Move Clockwork Keeper/ }).first();
  await move.hover();
  const hover = page.locator('[data-testid="card-preview"][data-mode="hover"]');
  await expect(hover).toBeVisible();
  proof.note("Hover opened the floating card preview");
  await page.mouse.move(5, 5);
  await expect(hover).toHaveCount(0);

  await move.click();
  const bar = page.getByTestId("play-action");
  await expect(bar).toContainText("1 unit selected");
  const view = bar.getByRole("button", { name: "View card" });
  await expect(view).toBeVisible();
  await proof.shot("1-move-action-with-view-card");

  await view.click();
  const dialog = page.getByRole("dialog", { name: "Clockwork Keeper, large preview" });
  await expect(dialog).toBeVisible();
  const text = dialog.getByTestId("card-text");
  await expect(text).toBeVisible();
  await expect(text).toContainText("as an additional cost to play me");
  const box = await text.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(1);
  expect(box!.height).toBeGreaterThan(1);
  proof.note(
    `Large preview card-text box: ${Math.round(box!.width)}x${Math.round(box!.height)} px`,
  );
  await proof.shot("2-large-preview-with-rules-text");

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(bar).toBeVisible();
  await expect(view).toBeFocused();
  proof.note("Esc closed the preview and returned focus to View card in the Move action");
  await proof.shot("3-esc-returns-focus-to-move-popover");

  await page.getByRole("button", { name: "Move here: Altar to Unity" }).click();
  const altar = page.getByRole("region", { name: "Battlefield Altar to Unity" });
  await expect(altar.getByRole("img", { name: /^Clockwork Keeper,/ })).toBeVisible();
  await expect(bar).toHaveCount(0);
  proof.note("Clockwork Keeper moved from the Base to Altar to Unity after the preview");
  await proof.shot("4-keeper-moved-after-preview");
});
