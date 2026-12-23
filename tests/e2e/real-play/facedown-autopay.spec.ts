import { expect } from "@playwright/test";
import { conquerAndHideBlock, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// #790: your Hidden Block sits in the Facedown Zone at the top-left of Altar to Unity. Its
// HandCard wrapper was wider than the 55% card, pushing the card and its Auto pay chip under
// the battlefield's overflow clip at 2560x1300: the staged card looked squashed and clicking
// "Auto pay for Block" timed out (found by the #782 property run on seed 4442; the same
// layout defect is reached here through the documented seed 1 Hidden path).
test("Your Facedown Block stays inside Altar to Unity and Auto pay is clickable", async ({
  page,
  proof,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "Auto pay chip is a desktop control; the phone uses Confirm play",
  );
  test.setTimeout(90_000);
  proof.seed = SEED;
  await page.setViewportSize({ width: 2560, height: 1300 });
  await startMatch(page, { deck: "azir", seed: SEED, skipAnimation: true });
  await conquerAndHideBlock(page);

  const zone = page.getByRole("region", { name: "Facedown Zone at Altar to Unity" });
  const card = zone.getByRole("button", { name: /^Select Block/ });
  await expect(card).toBeEnabled();
  await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "true");

  const auto = page.getByRole("button", { name: "Auto pay for Block", exact: true });
  await expect(auto).toBeVisible();
  const geometry = await page.evaluate(() => {
    const rect = (el: Element) => {
      const r = el.getBoundingClientRect();
      return {
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    };
    const battlefield = document.querySelector(
      '[data-area="battlefield"][aria-label="Battlefield Altar to Unity"]',
    )!;
    const cardEl = document.querySelector(
      '[aria-label^="Facedown Zone at"] [aria-label^="Block"]',
    )!;
    const cardButton = cardEl.closest("button")!;
    const autoEl = document.querySelector('[aria-label="Auto pay for Block"]')!;
    const bf = rect(battlefield);
    const cardBox = rect(cardEl);
    const cardButtonBox = rect(cardButton);
    const autoBox = rect(autoEl);
    const autoCenter = document.elementFromPoint(
      autoBox.left + autoBox.width / 2,
      autoBox.top + autoBox.height / 2,
    );
    const cardCenter = document.elementFromPoint(
      cardButtonBox.left + cardButtonBox.width / 2,
      cardButtonBox.top + cardButtonBox.height / 2,
    );
    return {
      bf,
      card: cardBox,
      auto: autoBox,
      centerInsideAuto: autoCenter !== null && autoEl.contains(autoCenter),
      centerInsideCard: cardCenter !== null && cardButton.contains(cardCenter),
      cardInsideBf:
        cardBox.left >= bf.left &&
        cardBox.top >= bf.top &&
        cardBox.right <= bf.right &&
        cardBox.bottom <= bf.bottom,
    };
  });
  proof.note(
    `Facedown Block card ${Math.round(geometry.card.left)},${Math.round(geometry.card.top)} inside Altar to Unity ${Math.round(geometry.bf.left)},${Math.round(geometry.bf.top)}: ${geometry.cardInsideBf}`,
  );
  proof.note(`Auto pay centre reaches the button: ${geometry.centerInsideAuto}`);
  proof.note(`Card centre still selects/deselects the card: ${geometry.centerInsideCard}`);
  await proof.shot("1-staged-block");
  expect(geometry.cardInsideBf).toBe(true);
  expect(geometry.centerInsideAuto).toBe(true);
  expect(geometry.centerInsideCard).toBe(true);

  await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "false");
  await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "true");

  await auto.click({ timeout: 2_500 });
  // 811.1.d.2: the Keeper is the only unit where Block was hidden, so it comes preselected.
  await expect(page.getByTestId("auto-play-summary")).toContainText("Block: Clockwork Keeper");
  proof.note("Auto pay for Block click completed and only the Keeper was offered as Block target");
  await proof.shot("2-after-auto-pay");
});
