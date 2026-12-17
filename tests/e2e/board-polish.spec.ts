import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton, openMenu } from "./helpers";

// #257: the practice board polish, the strong moments and the result screen,
// on both the desktop and the mobile project.

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const table = (page: Page) => page.getByTestId("match-table");
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("real starter cards show their art and name in the hand and on the battlefields", async ({
  page,
}) => {
  await page.goto("/practice?scenario=incinerate");
  await expect(table(page)).toBeVisible();

  const hand = page.getByRole("list", { name: "Cards in your hand" });
  const cards = hand.locator('[role="img"]');
  await expect(cards.first()).toBeVisible();
  const first = cards.first();
  await expect(first.getByTestId("card-art-frame")).toBeVisible();
  await expect(first.getByTestId("card-art")).toBeVisible();
  // The printed art carries the name: no text overlay, the name stays the accessible name.
  await expect(first).toHaveAttribute("aria-label", /\S/);
  await expect(first.locator('[class*="cardName"]')).toHaveCount(0);

  for (const battlefield of ["Windswept Hillock", "Trifarian War Camp"]) {
    const region = page.getByRole("region", { name: `Battlefield ${battlefield}` });
    await expect(region.getByRole("heading", { name: battlefield })).toBeVisible();
    await expect(region.getByTestId("card-art-frame").first()).toBeVisible();
  }
});

test("card states read differently on the board without opening a card", async ({ page }) => {
  await page.goto("/dev/table?scenario=full-board");
  const exhausted = page.getByRole("img", { name: /Annie - Fiery, .*exhausted/ }).first();
  await expect(exhausted).toBeVisible();
  expect(await exhausted.evaluate((el) => getComputedStyle(el).transform)).not.toBe("none");

  const damaged = page.getByRole("img", { name: /Sai Scout, .*2 damage/ }).first();
  await expect(damaged.locator('[class*="damage"]')).toHaveText("2");

  const buffed = page.getByRole("img", { name: /Pouty Poro, .*buffed/ }).first();
  await expect(buffed.locator('[class*="buff"]')).toHaveText("+1");

  const stunned = page.getByRole("img", { name: /Petty Officer, .*stunned/ }).first();
  expect(await stunned.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("dashed");
});

test("playable and selected cards stand out on the board", async ({ page }) => {
  await page.goto("/practice?scenario=incinerate");
  const incinerate = page.getByRole("button", { name: /^Select Incinerate/ });
  await expect(incinerate).toHaveCSS("outline-style", "solid");
  const idleOffset = await incinerate.evaluate((el) => getComputedStyle(el).outlineOffset);
  await incinerate.click();
  await expect(incinerate).toHaveAttribute("aria-pressed", "true");
  expect(await incinerate.evaluate((el) => getComputedStyle(el).outlineWidth)).toBe("2px");
  expect(await incinerate.evaluate((el) => getComputedStyle(el).outlineOffset)).not.toBe(
    idleOffset,
  );
});

test("the match header carries turn, score, win condition, seed, seat and controls", async ({
  page,
  isMobile,
}) => {
  await page.goto("/practice?scenario=incinerate");
  const header = page.getByTestId("match-header");
  await expect(header).toContainText("Turn 5");
  await expect(header).toContainText("First to 8");
  await expect(header.getByLabel("You: 2 of 8 points")).toBeVisible();
  await expect(header.getByLabel("Opponent: 1 of 8 points")).toBeVisible();
  if (isMobile) {
    await expect(header.getByText("Scenario incinerate")).toBeHidden();
  } else {
    await expect(header.getByText("Scenario incinerate")).toBeVisible();
  }
  await expect(header.getByTestId("active-seat")).toHaveText("Player 1");
  await openMenu(page);
  for (const name of ["Undo", "Redo", "Concede"]) {
    await expect(header.getByRole("button", { name, exact: true })).toBeVisible();
  }
  if (isMobile)
    await expect(header.getByRole("button", { name: "Log", exact: true })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("the result screen shows the summary and keeps New game, Replay same shuffle and Back to Play", async ({
  page,
}) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await expect(page.getByRole("heading", { name: /mulligan/i })).toBeVisible();
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  const result = page.getByTestId("game-result");
  await expect(result).toBeVisible();
  await expect(result).toHaveAttribute("data-outcome", "loss");
  await expect(result.getByRole("heading", { name: "Opponent wins" })).toBeVisible();
  await expect(result.getByText("Match complete · Defeat")).toBeVisible();
  await expect(result.getByLabel("Final score")).toContainText("You");
  await expect(result.getByLabel("Final score")).toContainText("Opponent");
  const summary = result.getByLabel("Match summary");
  await expect(summary).toContainText("First to");
  await expect(summary).toContainText("Turns");
  await expect(result.getByRole("button", { name: "New game" })).toBeVisible();
  await expect(result.getByRole("button", { name: "Replay same shuffle" })).toBeVisible();
  const back = result.getByRole("link", { name: "Back to Play" });
  await expect(back).toBeVisible();
  const box = (await back.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await back.click();
  await expect(page).toHaveURL(/\/play$/);
});

test("the combat damage decision and the turn log stay usable on screen", async ({
  page,
  isMobile,
}) => {
  await page.goto("/practice?scenario=assign-damage");
  const panel = page.getByRole("form", { name: "Assign combat damage" });
  await expect(panel).toBeVisible();
  await expect(page.getByTestId("battlefield-status").first()).toBeVisible();
  // #474: the combat decision sits next to the battlefields, centred on their row; on a portrait
  // phone (#534) it sits under the row so the units taking damage stay in sight.
  const decision = (await page.getByTestId("decision").boundingBox())!;
  const row = (await page.locator('[data-area="battlefields"]').boundingBox())!;
  const viewport = page.viewportSize()!;
  if (isMobile && viewport.height > 500) {
    await expect(page.getByTestId("decision")).toHaveAttribute("data-table-prompt", "true");
    const placed = (await page.getByTestId("decision").boundingBox())!;
    expect(placed.y).toBeGreaterThanOrEqual(row.y + row.height - 1);
  } else {
    expect(
      Math.abs(decision.y + decision.height / 2 - (row.y + row.height / 2)),
    ).toBeLessThanOrEqual(2);
  }
  expect(decision.y).toBeGreaterThanOrEqual(0);
  expect(decision.y + decision.height).toBeLessThanOrEqual(viewport.height);
  if (isMobile) expect(decision.width).toBeLessThanOrEqual(390);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await page.goto("/practice?scenario=incinerate");
  const log = page.getByTestId("log-section");
  if (!isMobile) {
    // #503: on desktop the log lives in the side panel; there is no drawer.
    await expect(log).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    return;
  }
  await expect(log).toBeHidden();
  await clickHeaderButton(page, "Log");
  await expect(log).toHaveAttribute("data-open", "true");
  await expect(page.getByRole("button", { name: "Close log" })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Close log" }).click();
  await expect(log).not.toHaveAttribute("data-open", "true");
});

test("the board and the panel sit side by side on desktop; on mobile the board owns the viewport", async ({
  page,
  isMobile,
}) => {
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator('[data-area="battlefields"]')).toBeVisible();
  const panel = (await page.locator('[data-area="panel"]').boundingBox())!;
  const battlefield = (await page.locator('[data-area="battlefields"]').boundingBox())!;
  if (!isMobile) {
    expect(panel.x).toBeGreaterThanOrEqual(battlefield.x + battlefield.width - 1);
  }
  const doc = await page.evaluate(() => ({
    sh: document.scrollingElement!.scrollHeight,
    ih: window.innerHeight,
  }));
  expect(doc.sh).toBeLessThanOrEqual(doc.ih);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
