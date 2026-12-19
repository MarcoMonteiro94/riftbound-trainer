import { expect, type Page } from "@playwright/test";
import { answer, endTurn, handCard, playFromHand, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test, type Proof } from "./support";

test.use(realPlayUse);

const SEED = 1;

// #890: the action popover's Cancel (✕) must be a 44x44 touch target like every other control
// on the phone, in the Play, Move and Ability popovers, without growing the 44px pill or
// causing horizontal overflow.
async function expectCancelTarget(page: Page, proof: Proof, label: string) {
  const popover = page.getByTestId("play-action");
  await expect(popover).toHaveAttribute("aria-label", label);
  await expect(popover).toBeVisible();
  await expect(popover).toHaveAttribute("data-placed", "true");
  // Let the popover finish its grow-in animation and its placement frame settle.
  await page.waitForTimeout(250);
  await popover.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));

  const cancel = popover.getByRole("button", { name: "Cancel", exact: true });
  await expect(cancel).toBeVisible();
  const metrics = await popover.evaluate((el) => {
    const box = (target: Element) => {
      const r = target.getBoundingClientRect();
      return {
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        w: r.width,
        h: r.height,
      };
    };
    const cancelButton = [...el.querySelectorAll("button")].find(
      (b) => b.getAttribute("aria-label") === "Cancel",
    )!;
    return {
      popover: box(el),
      cancel: box(cancelButton),
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });

  proof.note(
    `${label} Cancel: ${metrics.cancel.w}x${metrics.cancel.h}px; popover ${metrics.popover.w}x${metrics.popover.h}px`,
  );
  expect(metrics.cancel.w, `${label}: Cancel width`).toBeGreaterThanOrEqual(44);
  expect(metrics.cancel.h, `${label}: Cancel height`).toBeGreaterThanOrEqual(44);
  expect(metrics.popover.h, `${label}: popover height stays 44px`).toBeLessThanOrEqual(44);
  expect(metrics.popover.left, `${label}: inside the viewport`).toBeGreaterThanOrEqual(0);
  expect(metrics.popover.right, `${label}: inside the viewport`).toBeLessThanOrEqual(
    metrics.innerWidth,
  );
  expect(metrics.scrollWidth, `${label}: no horizontal overflow`).toBeLessThanOrEqual(
    metrics.clientWidth,
  );
}

test("mobile: the action popover Cancel is a 44x44 touch target in Play, Move and Ability", async ({
  page,
  proof,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/890",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED, skipAnimation: true });

  // Turn 1: select Clockwork Keeper from the opening hand to open the Play popover.
  await handCard(page, "Clockwork Keeper").click();
  await expectCancelTarget(page, proof, "Play action");
  await proof.shot("1-play-popover");
  await page.getByTestId("play-action").getByRole("button", { name: "Confirm play" }).click();
  await answer(page, false);
  await expect(page.getByTestId("play-action")).toHaveCount(0);

  // Turn 2: the ready Clockwork Keeper opens the Move popover.
  await endTurn(page);
  const move = page.getByRole("button", { name: /^Move Clockwork Keeper/ }).first();
  await expect(move).toBeVisible();
  await move.click();
  await expectCancelTarget(page, proof, "Move action");
  await proof.shot("2-move-popover");
  await page.getByTestId("play-action").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByTestId("play-action")).toHaveCount(0);

  // Playing an Equipment this turn makes Azir's Legend ability legal (1 Energy, Exhaust).
  await playFromHand(page, "Doran's Shield");
  const legend = page.getByRole("button", { name: /^Abilities of Azir/ }).first();
  await expect(legend).toBeVisible();
  await legend.click();
  await expectCancelTarget(page, proof, "Ability action");
  await proof.shot("3-ability-popover");
});
