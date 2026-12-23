import { expect, test, type Locator, type Page } from "@playwright/test";

// #506: each battlefield shows, for each side with units there, a "⚔ N" badge
// with the side's total Effective Might, in a notch of the edge on the owner's
// side (bottom for you, top for the opponent). No units on a side, no badge.
// "showdown" has your one unit (2 Might) at a battlefield; the full-board
// preview has both sides at Navori Fighting Pit and two buffed units at
// Windswept Hillock (printed 13, 16 with the buffs).
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

const field = (page: Page, name: string) =>
  page.getByRole("region", { name: `Battlefield ${name}`, exact: true });
const badge = (bf: Locator, side: "you" | "opponent") =>
  bf.locator(`[data-testid="battlefield-might"][data-side="${side}"]`);

async function expectNoScroll(page: Page, at: string) {
  const scroll = await page.evaluate(() => ({
    sh: document.documentElement.scrollHeight,
    sw: document.documentElement.scrollWidth,
    ih: innerHeight,
    iw: innerWidth,
  }));
  expect(scroll.sh, `${at}: no vertical scroll`).toBeLessThanOrEqual(scroll.ih);
  expect(scroll.sw, `${at}: no horizontal scroll`).toBeLessThanOrEqual(scroll.iw);
}

/** The badge reads `value`, is legible (≥ 10px) and sits on its side's edge. */
async function expectBadge(bf: Locator, side: "you" | "opponent", value: number, at: string) {
  const el = badge(bf, side);
  await expect(el, at).toBeVisible();
  await expect(el, at).toHaveText(String(value));
  const whose = side === "you" ? "Your" : "Opponent's";
  await expect(el, at).toHaveAttribute("aria-label", `${whose} Might here: ${value}`);
  const fontSize = await el.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  expect(fontSize, `${at}: font`).toBeGreaterThanOrEqual(10);
  const zone = (await bf.boundingBox())!;
  const box = (await el.boundingBox())!;
  expect(box.x, `${at}: inside`).toBeGreaterThanOrEqual(zone.x);
  expect(box.x + box.width, `${at}: inside`).toBeLessThanOrEqual(zone.x + zone.width + 0.5);
  // #1341: when the measured fan is active your total moves into the header so it
  // never covers the Might of the units in the corner.
  const inHead =
    side === "you" &&
    (await bf.locator('header [data-testid="battlefield-might"][data-side="you"]').count()) > 0;
  if (inHead) return;
  const edge = side === "you" ? zone.y + zone.height - (box.y + box.height) : box.y - zone.y;
  expect(Math.abs(edge), `${at}: on the ${side === "you" ? "bottom" : "top"} edge`).toBeLessThan(3);
}

for (const viewport of VIEWPORTS) {
  const at = `${viewport.width}x${viewport.height}`;

  test(`showdown: your side has a badge, the empty side and battlefield none at ${at}`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the viewport loop runs once");
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=showdown");
    const bfs = page.locator('[data-area="battlefield"]');
    await expect(bfs).toHaveCount(2);
    const occupied = bfs.filter({ has: page.locator('[data-testid="battlefield-might"]') });
    await expect(occupied).toHaveCount(1);
    await expectBadge(occupied, "you", 2, at);
    await expect(badge(occupied, "opponent"), at).toHaveCount(0);
    await expect(page.locator('[data-testid="battlefield-might"]')).toHaveCount(1);
    await expectNoScroll(page, at);
  });

  test(`both sides: the opponent on top, you at the bottom, buffs counted at ${at}`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the viewport loop runs once");
    await page.setViewportSize(viewport);
    await page.goto("/dev/table?scenario=full-board");
    const pit = field(page, "Navori Fighting Pit");
    await expectBadge(pit, "opponent", 9, at);
    await expectBadge(pit, "you", 4, at);
    const hillock = field(page, "Windswept Hillock");
    await expectBadge(hillock, "you", 16, at);
    await expect(badge(hillock, "opponent"), at).toHaveCount(0);
    await expectNoScroll(page, at);
  });
}
