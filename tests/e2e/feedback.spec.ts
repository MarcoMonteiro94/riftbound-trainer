import { expect, test, type Page } from "@playwright/test";
import { closeSetup, openSetup } from "./helpers";

// #269: feedback de jogada, avisos de turno/Showdown/pontuação e acessibilidade
// no desktop e no celular. A garantia final é o CI (projetos desktop e mobile).

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const notice = (page: Page) => page.getByTestId("match-notice");
const region = (page: Page) => page.getByTestId("match-notice-region");
const chainAction = (page: Page) => page.getByTestId("chain-action");
const controls = (page: Page) => page.getByRole("region", { name: "Practice" });

/** Hot-seat by hand (#123): auto-switch off, then the screen plays `who`. */
async function playAs(page: Page, who: "Player 1" | "Player 2") {
  await openSetup(page);
  const auto = controls(page).getByLabel("Switch to the player who acts");
  if (await auto.isChecked()) await auto.uncheck();
  await controls(page).getByRole("button", { name: who }).click();
  await closeSetup(page);
}

function intersects(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

test("End Turn shows the turn notice and updates the polite live region", async ({ page }) => {
  await page.goto("/practice?scenario=main-phase");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(region(page)).toHaveAttribute("aria-live", "polite");
  await expect(region(page)).toHaveAttribute("aria-atomic", "true");
  await expect(region(page)).toHaveText("");

  const header = page.getByTestId("match-header");
  const status = header.getByText(/^Turn \d/);
  await expect(status).toContainText("Turn 1");
  await chainAction(page).click();

  await expect(notice(page)).toBeVisible();
  await expect(notice(page)).toHaveAttribute("data-kind", "turn");
  await expect(notice(page)).toHaveText(/^(Your turn|Opponent's turn)$/);
  await expect(region(page)).toHaveText((await notice(page).textContent())!);
  await expect(status).toContainText("Turn 1");
  await expect(header).toContainText("First to 8");

  // The transient notice stays out of the way of the hand and the battlefield.
  const noticeBox = (await notice(page).boundingBox())!;
  for (const area of ["hand", "battlefields"]) {
    const box = await page.locator(`[data-area="${area}"]`).first().boundingBox();
    if (box) expect(intersects(noticeBox, box), area).toBe(false);
  }
});

test("playing a card shows short feedback without blocking the next play input", async ({
  page,
}) => {
  await page.goto("/practice?scenario=incinerate");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await page
    .getByRole("button", { name: /^Select Pouty Poro/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Play here: Your Base" }).click();

  const base = page.getByRole("region", { name: "Your Base" });
  const entered = base.locator('[data-feedback="enter"]');
  await expect(entered).toHaveCount(1);
  const layer = entered.locator('[data-feedback-layer="enter"]');
  await expect(layer).toHaveCount(1);
  const timing = await layer.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      name: style.animationName,
      duration: parseFloat(style.animationDuration),
      pointerEvents: style.pointerEvents,
    };
  });
  expect(timing.name).not.toBe("none");
  expect(timing.duration).toBeGreaterThanOrEqual(0.15);
  expect(timing.duration).toBeLessThanOrEqual(0.3);
  expect(timing.pointerEvents).toBe("none");

  // The feedback is still on screen; the next card selection is accepted.
  const incinerate = page.getByRole("button", { name: /^Select Incinerate/ });
  await incinerate.click();
  await expect(incinerate).toHaveAttribute("aria-pressed", "true");
  await expect(layer).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Cancel" })).toBeVisible();
});

test("moving and scoring update the board with feedback and a score notice", async ({ page }) => {
  await page.goto("/practice?scenario=two-units");
  await page
    .getByRole("button", { name: /^Move a-unit-2/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: a-bf-2" }).click();

  const bf = page.getByRole("region", { name: "Battlefield a-bf-2" });
  await expect(bf.getByRole("img", { name: /^a-unit-2/ })).toHaveCount(1);
  await expect(bf.locator('[data-feedback="move"]')).toHaveCount(1);
  await expect(bf).toHaveAttribute("data-feedback", "showdown");
  await expect(notice(page)).toHaveText("Showdown at a-bf-2");

  await playAs(page, "Player 1");
  await chainAction(page).click();
  await playAs(page, "Player 2");
  await chainAction(page).click();

  await expect(page.getByRole("group", { name: /^You: 1 of \d+ points$/ })).toHaveCount(0);
  await expect(page.getByRole("group", { name: /^Opponent: 1 of \d+ points$/ })).toBeVisible();
  await expect(notice(page)).toHaveAttribute("data-kind", "score");
  await expect(notice(page)).toHaveText(/^(Your|Opponent) scored$/);
  await expect(region(page)).toHaveText((await notice(page).textContent())!);
  await expect(page.getByTestId("match-header").locator('[data-feedback="score"]')).toHaveCount(1);
  await expect(bf).toHaveAttribute("data-status", "controlled");
});

test("with reduced motion no animation runs and the flow still passes", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/practice?scenario=two-units");
  await expect(page.getByTestId("match-table")).toBeVisible();

  await page
    .getByRole("button", { name: /^Move a-unit-2/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: a-bf-2" }).click();
  const bf = page.getByRole("region", { name: "Battlefield a-bf-2" });
  await expect(bf.getByRole("img", { name: /^a-unit-2/ })).toHaveCount(1);
  const layer = bf.locator('[data-feedback-layer="move"]');
  await expect(layer).toHaveCount(1);
  expect(await layer.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  await expect(notice(page)).toHaveText("Showdown at a-bf-2");
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);

  await playAs(page, "Player 1");
  await chainAction(page).click();
  await playAs(page, "Player 2");
  await chainAction(page).click();
  await expect(page.getByRole("group", { name: /^Opponent: 1 of \d+ points$/ })).toBeVisible();
  await expect(notice(page)).toHaveAttribute("data-kind", "score");
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test("on a phone damage, buff, exhausted and Contested read without colour alone", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "phone composition only");
  await page.goto("/dev/table?scenario=full-board");

  const damaged = page.getByRole("img", { name: /Sai Scout, .*2 damage/ }).first();
  const damageBadge = damaged.locator('[class*="damage"]');
  await expect(damageBadge).toHaveText("2");
  await expect(damageBadge).toBeVisible();
  const damageCardBox = (await damaged.boundingBox())!;
  const damageBox = (await damageBadge.boundingBox())!;
  expect(damageBox.x).toBeGreaterThanOrEqual(damageCardBox.x - 1);
  expect(damageBox.x + damageBox.width).toBeLessThanOrEqual(
    damageCardBox.x + damageCardBox.width + 1,
  );

  const buffed = page.getByRole("img", { name: /Pouty Poro, .*buffed/ }).first();
  const buff = buffed.locator('[class*="buff"]');
  await expect(buff).toHaveText("+1");
  expect(await buff.evaluate((el) => getComputedStyle(el).display)).not.toBe("none");
  const buffCardBox = (await buffed.boundingBox())!;
  const buffBox = (await buff.boundingBox())!;
  expect(buffBox.width).toBeGreaterThan(0);
  expect(buffBox.x).toBeGreaterThanOrEqual(buffCardBox.x - 1);
  expect(buffBox.x + buffBox.width).toBeLessThanOrEqual(buffCardBox.x + buffCardBox.width + 1);

  // Exhausted is not colour alone: the card is turned and dimmed, its
  // accessible name says so, and the Runes zone counts ready/exhausted.
  const exhausted = page.getByRole("img", { name: /Annie - Fiery, .*exhausted/ }).first();
  await expect(exhausted).toBeVisible();
  await expect(exhausted).toHaveAttribute("data-exhausted", "true");
  const transform = await exhausted.evaluate((el) => getComputedStyle(el).transform);
  expect(transform).not.toBe("none");

  const contested = page.locator('[data-status="contested"]');
  await expect(contested).toHaveCount(1);
  const chip = contested.getByTestId("battlefield-status");
  await expect(chip).toContainText("Contested");
  await expect(chip).toBeVisible();
  const bfBox = (await contested.boundingBox())!;
  const chipBox = (await chip.boundingBox())!;
  expect(chipBox.x).toBeGreaterThanOrEqual(bfBox.x - 1);
  expect(chipBox.x + chipBox.width).toBeLessThanOrEqual(bfBox.x + bfBox.width + 1);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
