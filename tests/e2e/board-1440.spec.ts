import { expect, test, type Locator, type Page } from "@playwright/test";

// #642: at 1440x900 the first-match tip stays off the side panel, exhausted units
// read their name and Might, the Recruit token shows its art, hovering a
// battlefield's art opens the floating preview while clicking it opens the large
// dialog (#981), and a battlefield with units on one side shows them at Base size.
// At 1280x720 the rail's decision shows its whole list and its Confirm without scrolling.

type Box = { x: number; y: number; width: number; height: number };
const overlap = (a: Box, b: Box) =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 &&
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1;

async function boxes(locator: Locator): Promise<Box[]> {
  const out: Box[] = [];
  for (const el of await locator.all()) {
    const b = await el.boundingBox();
    if (b !== null && b.width > 0 && b.height > 0) out.push(b);
  }
  return out;
}

async function board(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dev/table?scenario=board-1440");
  await expect(page.locator('[data-area="battlefield"]').first()).toBeVisible();
}

test("#642: the tip chip never covers the side panel's text at 1440x900", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop rail");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=showdown&vs=bot");
  const coach = page.getByTestId("coach-mark");
  await expect(coach).toBeVisible();
  await expect(coach).not.toHaveAttribute("data-state", "measuring");
  await page.waitForTimeout(300);
  const chip = (await page.getByTestId("onboarding-tip").boundingBox())!;
  const panelText = page.locator(
    '[data-area="panel"] :is([data-testid="bot-status"], label, h2, h3, p, li)',
  );
  for (const b of await boxes(panelText)) {
    expect(overlap(chip, b), `chip ${JSON.stringify(chip)} over ${JSON.stringify(b)}`).toBe(false);
  }
});

test("#642: exhausted units read their name and Might, and the Recruit has art", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "1440x900 board");
  await board(page);
  const exhausted = page.locator("[data-exhausted-caption]");
  expect(await exhausted.count()).toBeGreaterThan(0);
  for (const caption of await exhausted.all()) {
    await expect(caption).toBeVisible();
    await expect(caption.locator("[data-caption-might]")).toHaveText(/^\d+$/);
  }
  const recruits = page.getByRole("img", { name: /^Recruit, unit/ });
  expect(await recruits.count()).toBeGreaterThanOrEqual(3);
  for (const recruit of await recruits.all()) {
    await expect(recruit.locator("img").first()).toBeVisible();
  }
});

test("#642: a one-sided battlefield shows its units at Base size", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "1440x900 board");
  await board(page);
  const navori = page.getByRole("region", { name: "Battlefield Navori Fighting Pit" });
  const units = navori.getByRole("img", { name: /, unit,/ });
  await expect(units).toHaveCount(5);
  for (const b of await boxes(units)) {
    // Upright 82x115 or exhausted 115x82: the long side is the Base card's height.
    expect(Math.max(b.width, b.height)).toBeGreaterThanOrEqual(105);
  }
});

test("#642/#981: a mouse hover previews the battlefield art, and a click opens its large dialog", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "mouse");
  await board(page);
  const art = page.getByRole("button", { name: "Preview Navori Fighting Pit" });
  await art.hover();
  const preview = page.getByTestId("card-preview");
  await expect(preview).toBeVisible();
  await expect(preview).toHaveAttribute("data-mode", "hover");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.mouse.move(4, 450);
  await expect(preview).toHaveCount(0);

  await art.click();
  const dialog = page.getByRole("dialog", { name: "Navori Fighting Pit, large preview" });
  await expect(dialog).toBeVisible();
  await expect(preview).toHaveAttribute("data-mode", "dialog");
  await expect(preview.getByTestId("card-text")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close preview" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(art).toBeFocused();
});

test("#1163: at 1280x720 the centred decision keeps its Confirm on screen", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "short desktop");
  await page.setViewportSize({ width: 1280, height: 720 });
  for (const scenario of ["annie-ready-runes", "decision-fallback"]) {
    await page.goto(`/practice?scenario=${scenario}`);
    const decision = page.getByTestId("decision");
    await expect(decision).toBeVisible();
    await expect(decision).toHaveAttribute("role", "dialog");
    await page.waitForTimeout(300);
    const box = (await decision.boundingBox())!;
    expect(box.x + box.width / 2, `${scenario}: centred x`).toBeCloseTo(640, 0);
    expect(box.y + box.height / 2, `${scenario}: centred y`).toBeCloseTo(360, 0);
    const confirm = (await decision.getByRole("button", { name: "Confirm" }).boundingBox())!;
    expect(confirm.y + confirm.height, `${scenario}: Confirm below the fold`).toBeLessThanOrEqual(
      720,
    );
  }
});
