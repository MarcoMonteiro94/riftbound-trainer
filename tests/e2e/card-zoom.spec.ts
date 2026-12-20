import { expect, test, type Locator, type Page } from "@playwright/test";

// #725: every visible card opens large by click or tap (View, a long press on the
// phone, a click on the desktop that plays or selects nothing), closes with Esc
// or a tap outside, and the game screen never scrolls. Desktop, phone portrait
// and phone landscape behave the same. The i725-r1-* screenshots go to
// test-results/.

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
] as const;

const dialog = (page: Page) => page.getByRole("dialog");

/** The i725-r1 screenshot, taken by the project that is native to the viewport. */
async function shot(page: Page, name: string, label: string) {
  const desktop = test.info().project.name === "desktop";
  if (desktop !== (page.viewportSize()!.width === 1440)) return;
  await page.screenshot({ path: `test-results/i725-r1-${name}-${label}.png` });
}

async function expectNoPageScroll(page: Page, label: string) {
  const size = await page.evaluate(() => ({
    sh: document.scrollingElement!.scrollHeight,
    sw: document.scrollingElement!.scrollWidth,
    h: window.innerHeight,
    w: window.innerWidth,
  }));
  expect(size.sh, `${label}: vertical page scroll`).toBeLessThanOrEqual(size.h);
  expect(size.sw, `${label}: horizontal page scroll`).toBeLessThanOrEqual(size.w);
}

/** The large card is open, whole on screen, with its rules text, and nothing scrolls. */
async function expectZoom(page: Page, name: string, label: string) {
  const open = dialog(page);
  await expect(open).toHaveAttribute("aria-label", `${name}, large preview`);
  const card = page.getByTestId("card-preview");
  await expect(card.locator("h3")).toHaveText(name);
  const box = (await card.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x, `${label}: preview left`).toBeGreaterThanOrEqual(0);
  expect(box.y, `${label}: preview top`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${label}: preview right`).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height, `${label}: preview bottom`).toBeLessThanOrEqual(viewport.height + 1);
  await expectNoPageScroll(page, label);
}

/** Esc closes; a tap outside closes too (after the close guard of a long press). */
async function closeBoth(page: Page, reopen: () => Promise<void>) {
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await reopen();
  await expect(dialog(page)).toBeVisible();
  await page.waitForTimeout(400);
  await dialog(page).click({ position: { x: 4, y: 4 } });
  await expect(dialog(page)).toHaveCount(0);
}

async function longPress(target: Locator) {
  const box = (await target.boundingBox())!;
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  // The open dialog inerts the table (#1068), so keep the element handle
  // instead of re-resolving a role locator for the finger lift.
  const handle = await target.elementHandle();
  if (handle === null) throw new Error("long press target disappeared");
  await handle.dispatchEvent("pointerdown", {
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    ...at,
  });
  await target.page().waitForTimeout(650);
  await handle.dispatchEvent("pointerup", { pointerType: "touch", pointerId: 7, ...at });
  await handle.dispose();
}

for (const viewport of VIEWPORTS) {
  const label = `${viewport.width}x${viewport.height}`;

  test(`${label}: a battlefield of the setup opens large without being picked`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/practice?seed=3");
    const pick = page.getByTestId("battlefield-pick");
    await expect(pick).toBeVisible();
    const option = pick.locator("[data-battlefield-index='0']");
    const name = (await option.textContent())!.trim();
    const view = pick.getByRole("button", { name: `View ${name}` });
    await view.click();
    await expectZoom(page, name, `${label} battlefield`);
    await shot(page, "battlefield", label);
    await closeBoth(page, () => view.click());
    // Still the pick: View chose nothing.
    await expect(pick).toBeVisible();
    await expect(page.getByTestId("setup-waiting")).toHaveCount(0);
  });

  test(`${label}: Legend and Champion open large before the match`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/practice?seed=3");
    const identities = page.getByRole("group", { name: "Legends and Champions" });
    await expect(identities).toBeVisible();
    await expectNoPageScroll(page, `${label} setup`);
    const views = identities.locator("[data-view-card]");
    await expect(views).toHaveCount(4);
    for (const index of [0, 1]) {
      const view = views.nth(index);
      const name = (await view.getAttribute("aria-label"))!.replace(/^View /, "");
      await view.click();
      await expectZoom(page, name, `${label} ${index === 0 ? "Legend" : "Champion"}`);
      if (index === 0) {
        await shot(page, "legend-champion", label);
      }
      await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);
    }
  });

  test(`${label}: a card on the board opens large and closes`, async ({ page, isMobile }) => {
    await page.setViewportSize(viewport);
    await page.goto("/practice?seed=3&setup=auto");
    await page.getByRole("button", { name: "Keep hand" }).click();
    await expect(page.getByTestId("match-table")).toBeVisible();
    const legend = page
      .locator('[data-area="opponent"]')
      .getByRole("region", { name: /Legend$/ })
      .getByRole("img")
      .first();
    await expect(legend).toBeVisible();
    const name = (await legend.getAttribute("aria-label"))!;
    // The desktop clicks the card (it is not a control); the phone holds it.
    const open = async () => {
      if (!isMobile && viewport.width >= 900) await legend.click();
      else await longPress(legend);
    };
    await open();
    await expect(dialog(page)).toBeVisible();
    const title = (await page.getByTestId("card-preview").locator("h3").textContent())!;
    expect(name).toContain(title);
    await expectZoom(page, title, `${label} board`);
    await shot(page, "board", label);
    await closeBoth(page, open);
  });
}
