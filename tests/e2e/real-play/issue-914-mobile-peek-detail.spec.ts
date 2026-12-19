import { expect } from "@playwright/test";
import { handCard, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;

// #914: on a phone, tapping an unplayable hand card opened the floating peek
// and the CardDetail dialog at the same time. A tap must leave only the detail,
// the same single surface a desktop click opens.
test("mobile: tapping an unplayable hand card opens only the card detail", async ({
  page,
  proof,
  isMobile,
}) => {
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/914",
  });
  test.skip(!isMobile, "phone tap opens the peek");
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED, skipAnimation: true });

  const block = handCard(page, "Block");
  await expect(block).toHaveAttribute("aria-disabled", "true");
  const box = (await block.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);

  await expect(page.getByTestId("card-detail")).toBeVisible();
  await expect(page.locator('[data-testid="card-preview"][data-mode="peek"]')).toHaveCount(0);
  await expect(page.getByTestId("card-preview")).toHaveCount(0);
  proof.note("Tapped unplayable Block on mobile: card-detail visible, peek count 0");
  await proof.shot("1-unplayable-tap-detail-only");
});
