import { expect, test, type Page } from "@playwright/test";
import { startMatch } from "../../scripts/play/driver";
import { clickHeaderButton } from "./helpers";
import {
  OVERLAY_THEMES,
  OVERLAY_VIEWPORTS,
  assertOverlay,
  resizeAndTheme,
} from "./support/overlay-matrix";

/** Desktop project measures 1440x900; mobile (Pixel 7, coarse pointer) measures 390/360/landscape. */
function viewportsFor(testInfo: {
  project: { name: string };
}): readonly (typeof OVERLAY_VIEWPORTS)[number][] {
  const phone = testInfo.project.name === "mobile";
  return OVERLAY_VIEWPORTS.filter((entry) => entry.width < 900 === phone);
}

async function visibleLeaveLink(page: Page) {
  return page
    .getByRole("link", { name: /^(Play|Leave)$/ })
    .filter({ visible: true })
    .first();
}

async function backgroundState(page: Page, confirmTestId: string) {
  return page.evaluate((testId) => {
    const header = document.querySelector<HTMLElement>('[data-testid="match-header"]')!;
    const hand = document.querySelector<HTMLElement>('[data-area="hand"]')!;
    const card =
      hand.querySelector<HTMLElement>('button[aria-label^="Select "], button[data-card-id]') ??
      hand.querySelector<HTMLElement>("button");
    const rect = card?.getBoundingClientRect();
    const hit = rect
      ? document.elementFromPoint(
          Math.max(0, Math.min(innerWidth - 1, rect.x + rect.width / 2)),
          Math.max(0, Math.min(innerHeight - 1, rect.y + rect.height / 2)),
        )
      : null;
    const portal = document.querySelector<HTMLElement>("[data-inline-confirm-backdrop]");
    const confirm = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    return {
      headerInert: header.closest("[inert]") !== null,
      headerAriaHidden: header.closest('[aria-hidden="true"]') !== null,
      handInert: hand.closest("[inert]") !== null,
      handAriaHidden: hand.closest('[aria-hidden="true"]') !== null,
      cardHitInConfirm: hit !== null && confirm !== null && confirm.contains(hit),
      cardHitInBackdrop:
        hit !== null && portal !== null && (hit === portal || portal.contains(hit)),
      cardHitIsCard: hit !== null && card !== null && (hit === card || card.contains(hit)),
    };
  }, confirmTestId);
}

test("board: Leave/Abandon confirmation is a modal dialog in 4 viewports × dark/light (#1186)", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });

  for (const viewport of viewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      const name = `Abandon ${viewport.name} ${theme}`;
      await resizeAndTheme(page, viewport, theme);
      const trigger = await visibleLeaveLink(page);
      await trigger.focus();
      await trigger.click();
      const dialog = page.getByRole("dialog", { name: "Confirm abandon match" });
      await expect(dialog, `${name}: dialog visible`).toBeVisible();
      await expect(dialog, `${name}: role dialog`).toHaveAttribute("role", "dialog");
      await expect(dialog, `${name}: aria-modal`).toHaveAttribute("aria-modal", "true");
      await expect(dialog, `${name}: accessible name`).toHaveAttribute(
        "aria-label",
        "Confirm abandon match",
      );
      await expect(
        dialog.getByRole("button", { name: "Keep playing" }),
        `${name}: safe action focused`,
      ).toBeFocused();

      await assertOverlay(page, {
        name,
        root: '[data-testid="abandon-confirm"]',
        panel: '[data-testid="abandon-confirm"]',
        actions: ["Keep playing", "Leave match"],
        modal: true,
        requireInert: true,
      });

      const openBackground = await backgroundState(page, "abandon-confirm");
      expect(openBackground, `${name}: background inert and card not clickable`).toEqual({
        headerInert: true,
        headerAriaHidden: true,
        handInert: true,
        handAriaHidden: true,
        cardHitInConfirm: false,
        cardHitInBackdrop: true,
        cardHitIsCard: false,
      });

      // Real pointer click on the backdrop (not a synthetic DOM event), outside the centered card.
      await page.mouse.click(6, 6);
      await expect(dialog, `${name}: backdrop click closes`).toHaveCount(0);
      await expect(trigger, `${name}: focus back on Leave/Play trigger`).toBeFocused();
      await expect(page).toHaveURL(/\/practice\?/);
      const closedBackground = await backgroundState(page, "abandon-confirm");
      expect(closedBackground, `${name}: board restored`).toMatchObject({
        headerInert: false,
        headerAriaHidden: false,
        handInert: false,
        handAriaHidden: false,
        cardHitIsCard: true,
      });

      await trigger.click();
      await expect(dialog, `${name}: reopen`).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog, `${name}: Escape closes`).toHaveCount(0);
      await expect(trigger, `${name}: focus back after Escape`).toBeFocused();
    }
  }
});

test("board: Concede confirmation is a modal dialog in 4 viewports × dark/light (#1186)", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startMatch(page, { deck: "azir", seed: 1, skipAnimation: true });

  for (const viewport of viewportsFor(testInfo)) {
    for (const theme of OVERLAY_THEMES) {
      const name = `Concede ${viewport.name} ${theme}`;
      await resizeAndTheme(page, viewport, theme);
      await clickHeaderButton(page, "Concede");
      const dialog = page.getByRole("dialog", { name: "Confirm concede" });
      await expect(dialog, `${name}: dialog visible`).toBeVisible();
      await expect(dialog, `${name}: role dialog`).toHaveAttribute("role", "dialog");
      await expect(dialog, `${name}: aria-modal`).toHaveAttribute("aria-modal", "true");
      await expect(dialog, `${name}: accessible name`).toHaveAttribute(
        "aria-label",
        "Confirm concede",
      );
      await expect(
        dialog.getByRole("button", { name: "Keep playing" }),
        `${name}: safe action focused`,
      ).toBeFocused();

      await assertOverlay(page, {
        name,
        root: '[data-testid="concede-confirm"]',
        panel: '[data-testid="concede-confirm"]',
        actions: ["Keep playing", "Concede game"],
        modal: true,
        requireInert: true,
      });

      const openBackground = await backgroundState(page, "concede-confirm");
      expect(openBackground, `${name}: background inert and card not clickable`).toEqual({
        headerInert: true,
        headerAriaHidden: true,
        handInert: true,
        handAriaHidden: true,
        cardHitInConfirm: false,
        cardHitInBackdrop: true,
        cardHitIsCard: false,
      });

      await page.mouse.click(6, 6);
      await expect(dialog, `${name}: backdrop click closes`).toHaveCount(0);
      const concedeTrigger = page
        .getByTestId("match-header")
        .getByRole("button", { name: "Concede", exact: true });
      await expect(concedeTrigger, `${name}: focus back on Concede trigger`).toBeFocused();
      await expect(page).toHaveURL(/\/practice\?/);
      const closedBackground = await backgroundState(page, "concede-confirm");
      expect(closedBackground, `${name}: board restored`).toMatchObject({
        headerInert: false,
        headerAriaHidden: false,
        handInert: false,
        handAriaHidden: false,
        cardHitIsCard: true,
      });

      await clickHeaderButton(page, "Concede");
      await expect(dialog, `${name}: reopen`).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog, `${name}: Escape closes`).toHaveCount(0);
      await expect(concedeTrigger, `${name}: focus back after Escape`).toBeFocused();
    }
  }
});
