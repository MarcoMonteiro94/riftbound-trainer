import { expect, test, type Page } from "@playwright/test";
import { openMenu } from "./helpers";

// First-match onboarding (#268): contextual tips, the unplayable-card detail
// surface and the header help drawer. Desktop and mobile projects.

const tip = (page: Page) => page.getByTestId("onboarding-tip");
// #535: a tip shows as a card beside its zone or, with no room (phones), as a chip.
const shownTip = (page: Page) => page.locator('[data-testid="coach-mark"] [data-shown="true"]');
async function dismissTip(page: Page) {
  const chip = page.getByTestId("onboarding-tip-chip");
  if (await chip.isVisible()) await chip.click();
  await tip(page).getByRole("button", { name: "Dismiss tip" }).click();
}
const helpButton = (page: Page) =>
  page.getByTestId("match-header").getByRole("button", { name: "Help" });
const drawer = (page: Page) => page.getByTestId("help-drawer");
const overlay = (page: Page) => page.getByTestId("help-overlay");
const detail = (page: Page) => page.getByTestId("card-detail");

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("The first-turn tip is gone on a later turn (#696)", async ({ page }) => {
  await page.goto("/practice?scenario=large-hand");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(page.getByTestId("match-header")).toContainText("Turn 13");
  await expect(tip(page)).toHaveCount(0);
});

test("Turn 1 shows the first-turn tip, dismisses it and remembers the choice across reloads", async ({
  page,
}) => {
  await page.goto("/practice?scenario=main-phase");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(page.getByTestId("match-header")).toContainText("Turn 1");
  await expect(shownTip(page)).toBeVisible();
  await expect(tip(page)).toContainText("Your first turn");
  await expect(tip(page)).toContainText(/Channel runes/);
  await expect(tip(page)).toContainText(/Base/);
  await expect(tip(page)).toContainText(/Battlefield/);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await dismissTip(page);
  await expect(tip(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(tip(page)).toHaveCount(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("tapping or focusing an unplayable card shows the card preview, engine reason and next step", async ({
  page,
}) => {
  await page.goto("/practice?scenario=main-three-runes");
  await expect(page.getByTestId("match-table")).toBeVisible();
  const expensive = page.getByRole("button", { name: /^Select a-unit-6/ }).first();
  await expect(expensive).toHaveAttribute("aria-disabled", "true");
  const seq = await page.getByTestId("match-table").getAttribute("data-seq");
  await expensive.click({ force: true });
  await expect(detail(page)).toBeVisible();
  await expect(detail(page)).toContainText("a-unit-6");
  await expect(detail(page).getByTestId("card-detail-preview")).toBeVisible();
  await expect(detail(page).getByTestId("unplayable-reason")).toHaveText("Insufficient runes");
  await expect(detail(page).getByTestId("unplayable-next-step")).toHaveText(
    "You get runes at the start of your turn. End the turn to continue.",
  );
  await expect(page.getByTestId("match-table")).toHaveAttribute("data-seq", seq!);
  await expect(page.getByRole("button", { name: /^Play here:/ })).toHaveCount(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await detail(page).getByRole("button", { name: "Close card details" }).click();
  await expect(detail(page)).toHaveCount(0);

  // Keyboard focus opens the same surface.
  await expensive.focus();
  await expect(detail(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(detail(page)).toHaveCount(0);
});

test("help opens from the header, lists the glossary and turn flow, closes with Esc and returns focus", async ({
  page,
  isMobile,
}) => {
  await page.goto("/practice?scenario=main-phase");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await openMenu(page);
  const help = helpButton(page);
  await help.focus();
  await page.keyboard.press("Enter");
  // #577: Help opens the board overlay; its Glossary button opens the drawer.
  await expect(overlay(page)).toBeVisible();
  await overlay(page).getByRole("button", { name: "Glossary" }).click();
  await expect(overlay(page)).toHaveCount(0);
  await expect(drawer(page)).toBeVisible();
  await expect(drawer(page)).toHaveAttribute("role", "dialog");
  await expect(drawer(page)).toHaveAttribute("aria-modal", "true");
  for (const term of [
    "Base",
    "Battlefield",
    "Chain",
    "Showdown",
    "Priority",
    "Rune Pool",
    "Exhaust/Ready",
    "Victory Score",
  ]) {
    await expect(drawer(page).locator("dt", { hasText: term })).toBeVisible();
  }
  await expect(drawer(page).getByRole("heading", { name: "How a turn flows" })).toBeVisible();
  await expect(drawer(page).locator("ol li")).toHaveCount(6);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await page.keyboard.press("Escape");
  await expect(drawer(page)).toHaveCount(0);
  if (isMobile) await expect(page.getByTestId("match-menu-toggle")).toBeFocused();
  else await expect(help).toBeFocused();
});

test("Replay tips clears the seen state and brings the tip back in the current match", async ({
  page,
}) => {
  await page.goto("/practice?scenario=main-phase");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(shownTip(page)).toBeVisible();
  await dismissTip(page);
  await expect(tip(page)).toHaveCount(0);

  await openMenu(page);
  await helpButton(page).click();
  await expect(overlay(page)).toBeVisible();
  await overlay(page).getByRole("button", { name: "Replay tips" }).click();
  await expect(overlay(page)).toHaveCount(0);
  await expect(shownTip(page)).toBeVisible();
  await expect(tip(page)).toContainText("Your first turn");

  await page.reload();
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(shownTip(page)).toBeVisible();
});

test("the header Help control is reachable and at least 44px on a phone", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout check");
  await page.goto("/practice?scenario=main-phase");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await openMenu(page);
  const box = await helpButton(page).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await helpButton(page).click();
  await expect(overlay(page)).toBeVisible();
  for (const button of await page.getByTestId("help-panel").locator("button").all()) {
    const target = await button.boundingBox();
    expect(target!.height).toBeGreaterThanOrEqual(44);
  }
  await overlay(page).getByRole("button", { name: "Glossary" }).click();
  await expect(drawer(page)).toBeVisible();
  for (const button of await drawer(page).locator("button").all()) {
    const target = await button.boundingBox();
    expect(target!.height).toBeGreaterThanOrEqual(44);
  }
});

// #685: on desktop the first-match tip stays on the board; the side column
// (chain, decision, turn log) is never covered, and the tip can be shown again.
test("on desktop the first-match tip never covers the side panel and Help replays it", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the side column is a desktop layout");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=main-phase");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(shownTip(page)).toBeVisible();
  const overlap = await page.evaluate(() => {
    const panel = document.querySelector('[data-area="panel"]')!.getBoundingClientRect();
    const shown = document.querySelector<HTMLElement>(
      '[data-testid="coach-mark"] [data-shown="true"]',
    )!;
    const r = shown.getBoundingClientRect();
    return Math.min(r.right, panel.right) - Math.max(r.left, panel.left) > 0.5;
  });
  expect(overlap, "the tip overlaps the side panel").toBe(false);
  await dismissTip(page);
  await expect(shownTip(page)).toHaveCount(0);
  await helpButton(page).click();
  await overlay(page).getByRole("button", { name: "Replay tips" }).click();
  await page.keyboard.press("Escape");
  await expect(shownTip(page)).toBeVisible();
});
