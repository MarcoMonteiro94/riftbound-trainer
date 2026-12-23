import { expect, test, type Page } from "@playwright/test";
import { answerChainWindow } from "../../scripts/play/driver";
import { openMenu } from "./helpers";

// #272: the play prompt, legal destination, actions and engine errors stay in
// the viewport on desktop and phone; on a phone the hand and Chain action are
// always reachable and the practice controls collapse behind "Setup".

const table = (page: Page) => page.getByTestId("match-table");
const actionBar = (page: Page) => page.getByTestId("play-action");
const chainAction = (page: Page) => page.getByTestId("chain-action");
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function withinViewport(page: Page, selector: ReturnType<Page["locator"]>) {
  const box = await selector.boundingBox();
  expect(box, "bounding box").not.toBeNull();
  const viewport = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.y).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 1);
}

test("desktop and mobile: the prompt, destination text and actions stay in the viewport", async ({
  page,
}) => {
  await page.goto("/practice?scenario=main-three-runes");
  await expect(table(page)).toBeVisible();
  await page
    .getByRole("button", { name: /^Select a-unit-2/ })
    .first()
    .click();
  const bar = actionBar(page);
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("status")).toHaveText("Play a-unit-2?");
  await withinViewport(page, bar);
  await withinViewport(page, bar.getByRole("status"));
  await withinViewport(page, bar.getByRole("button", { name: "Choose runes" }));
  await withinViewport(page, bar.getByRole("button", { name: "Cancel" }));
  // The action grows in from its card (#536): measure it once it has settled.
  await bar.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  for (const button of await bar.getByRole("button").all()) {
    if (!(await button.isVisible())) continue;
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }

  await withinViewport(page, bar.getByRole("button", { name: "Confirm play" }));
  await bar.getByRole("button", { name: "Choose runes" }).click();
  await expect(bar.getByRole("status")).toContainText("Cost covered.");
  await withinViewport(page, bar.getByRole("button", { name: "Confirm play" }));
  await bar.getByRole("button", { name: "Cancel" }).click();
  await expect(actionBar(page)).toHaveCount(0);

  // Escape still cancels the selection and its prompt.
  await page
    .getByRole("button", { name: /^Select a-unit-2/ })
    .first()
    .click();
  await expect(actionBar(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(actionBar(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Play here:/ })).toHaveCount(0);
});

test("desktop and mobile: an engine error appears in the action bar", async ({ page }) => {
  await page.goto("/practice?scenario=two-units");
  await expect(table(page)).toBeVisible();
  await page
    .getByRole("button", { name: /^Move a-unit-2/ })
    .first()
    .click();
  await expect(page.getByRole("button", { name: /^Move here:/ })).toHaveCount(2);
  // Two destinations in the same tick: the second move is stale and rejected by the engine.
  await page.evaluate(() => {
    const destinations = [
      ...document.querySelectorAll<HTMLButtonElement>('[aria-label^="Move here:"]'),
    ];
    destinations[0]?.click();
    destinations[1]?.click();
  });
  const alert = actionBar(page).getByRole("alert");
  await expect(alert).toContainText("These units can no longer move there.");
  await withinViewport(page, alert);
  await withinViewport(page, actionBar(page));
  await actionBar(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(actionBar(page)).toHaveCount(0);
});

test("mobile: the Chain action and hand are in the first screen and Setup is collapsed", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  await page.goto("/practice?scenario=main-three-runes");
  await expect(table(page)).toBeVisible();

  await withinViewport(page, chainAction(page));
  await expect(chainAction(page)).toHaveText("End Turn");
  const hand = page.locator('[data-area="hand"]');
  await withinViewport(page, hand);

  await openMenu(page);
  const toggle = page.getByTestId("setup-toggle");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole("region", { name: "Practice" })).toBeHidden();
  await toggle.click();
  await expect(page.getByTestId("setup-toggle")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("region", { name: "Practice" })).toBeVisible();
  await page.getByRole("button", { name: "Close setup" }).click();
  await expect(page.getByRole("region", { name: "Practice" })).toBeHidden();

  // Selecting from the hand needs no scroll: the prompt lands in view.
  await page
    .getByRole("button", { name: /^Select a-unit-2/ })
    .first()
    .click();
  await withinViewport(page, actionBar(page));
  await expect(actionBar(page).getByRole("status")).toHaveText("Play a-unit-2?");
  await expect(page.getByRole("button", { name: "Choose runes" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("mobile: play, move and finish the turn with no scroll and 44px targets", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone flow");
  await page.goto("/practice?scenario=two-units");
  await expect(table(page)).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const scrollBefore = await page.evaluate(() => window.scrollY);

  const base = page.getByRole("region", { name: "Your Base" });
  await withinViewport(page, base);
  await page.getByRole("button", { name: /^Select a-unit-1/ }).click();
  await withinViewport(page, actionBar(page));
  const playHere = page.getByRole("button", { name: "Play here: Your Base" });
  await withinViewport(page, playHere);
  await playHere.click();
  await expect(base.getByRole("img", { name: /^a-unit-1/ })).toHaveCount(1);

  const unit = page.getByRole("button", { name: /^Move a-unit-2/ }).first();
  await withinViewport(page, unit);
  await unit.click();
  await withinViewport(page, actionBar(page));
  // Destinations are chosen on the table (#536); the action bar keeps View card and Cancel.
  await expect(actionBar(page).getByRole("button")).toHaveCount(2);
  await expect(actionBar(page).getByRole("button", { name: "View card" })).toBeVisible();
  await expect(actionBar(page).getByRole("button", { name: "Cancel" })).toBeVisible();
  const moveTo = page.getByRole("button", { name: "Move here: a-bf-2" });
  await withinViewport(page, moveTo);
  expect((await moveTo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await moveTo.click();

  // The chain primary action is always reachable; finish the turn from it.
  await withinViewport(page, chainAction(page));
  const box = (await chainAction(page).boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  // #1295: the shared 500ms lock also guards Classic; wait for it to clear.
  for (let i = 0; i < 20; i++) {
    const label = (await chainAction(page).textContent())?.trim();
    if (label === "End Turn") break;
    await answerChainWindow(page);
    await page.waitForTimeout(100);
  }
  await expect(chainAction(page)).toHaveText("End Turn");
  await chainAction(page).click();
  await expect(page.getByTestId("match-header")).toContainText("Turn 3");

  expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
