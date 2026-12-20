import { expect, test, type Page } from "@playwright/test";

// #1073: no celular a mão é um dock fixo acima da barra inferior (retrato) ou
// do campo (paisagem), e a Base cheia (Gold/tokens/unidades) absorve o conteúdo
// na própria faixa, sem empurrar a mão para trás do menu/rail. Cobre a matriz
// de viewports, os estados normal/lotado/mão cheia e desktop dark/light.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

type Box = { x: number; y: number; width: number; height: number };

const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width - 0.5 &&
  b.x < a.x + a.width - 0.5 &&
  a.y < b.y + b.height - 0.5 &&
  b.y < a.y + a.height - 0.5;

async function handGeometry(page: Page) {
  return page.evaluate(() => {
    const rectOf = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return (
        rect.width > 1 &&
        rect.height > 1 &&
        style.display !== "none" &&
        style.visibility !== "hidden"
      );
    };
    const cards = [...document.querySelectorAll<HTMLElement>('[data-area="hand"] li')].map((li) => {
      const rect = li.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        box: rectOf(li),
        hit: hit !== null && hit.closest('[data-area="hand"]') !== null,
      };
    });
    const chrome = [
      '[data-testid="board-rail"]',
      '[data-testid="match-header"]',
      '[data-testid="board-icons"]',
      '[data-testid="battlefield-prompt"]',
    ]
      .map((selector) => document.querySelector(selector))
      .filter((element): element is Element => element !== null && visible(element))
      .map((element) => rectOf(element));
    const hand = document.querySelector('[data-area="hand"]');
    const rail = document.querySelector('[data-testid="board-rail"]');
    const battlefields = document.querySelector('[aria-label="Battlefields"]');
    const base = document.querySelector('[data-area="you"] [aria-label="Your Base"]');
    return {
      cards,
      chrome,
      hand: hand === null ? null : rectOf(hand),
      rail: rail === null ? null : rectOf(rail),
      battlefields: battlefields === null ? null : rectOf(battlefields),
      base: base === null ? null : rectOf(base),
      viewport: { width: innerWidth, height: innerHeight },
      scroll: {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      },
    };
  });
}

function expectInsideViewport(box: Box, viewport: { width: number; height: number }, at: string) {
  expect(box.x, `${at}: left`).toBeGreaterThanOrEqual(-0.5);
  expect(box.y, `${at}: top`).toBeGreaterThanOrEqual(-0.5);
  expect(box.x + box.width, `${at}: right`).toBeLessThanOrEqual(viewport.width + 0.5);
  expect(box.y + box.height, `${at}: bottom`).toBeLessThanOrEqual(viewport.height + 0.5);
}

const MOBILE = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

for (const viewport of MOBILE) {
  const size = `${viewport.width}x${viewport.height}`;

  test(`mobile ${size}: hand cards stay whole above the rail and answer the centre hit`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
    await page.setViewportSize(viewport);
    for (const scenario of ["incinerate", "large-hand"] as const) {
      await page.goto(`/practice?scenario=${scenario}`);
      await expect(page.getByTestId("match-table")).toBeVisible();
      const geo = await handGeometry(page);
      expect(geo.scroll.height, `${size} ${scenario}: no vertical scroll`).toBeLessThanOrEqual(
        geo.viewport.height + 0.5,
      );
      expect(geo.scroll.width, `${size} ${scenario}: no horizontal scroll`).toBeLessThanOrEqual(
        geo.viewport.width + 0.5,
      );
      expect(geo.cards.length, `${size} ${scenario}: hand cards`).toBeGreaterThan(0);
      for (const [index, card] of geo.cards.entries()) {
        expectInsideViewport(card.box, geo.viewport, `${size} ${scenario} card ${index}`);
        for (const [chromeIndex, chrome] of geo.chrome.entries()) {
          expect(
            overlaps(card.box, chrome),
            `${size} ${scenario}: card ${index} clear of chrome ${chromeIndex}`,
          ).toBe(false);
        }
        expect(card.hit, `${size} ${scenario}: card ${index} centre hit`).toBe(true);
      }
      expect(geo.battlefields, `${size} ${scenario}: battlefields`).not.toBeNull();
      expect(
        geo.battlefields!.height,
        `${size} ${scenario}: battlefield height`,
      ).toBeGreaterThanOrEqual(100);
      expect(geo.hand, `${size} ${scenario}: hand dock`).not.toBeNull();
      expect(
        geo.hand!.y,
        `${size} ${scenario}: hand above the battlefields`,
      ).toBeGreaterThanOrEqual(geo.battlefields!.y + geo.battlefields!.height - 0.5);
    }
  });

  test(`mobile ${size}: a crowded Base keeps the hand dock and the field readable`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
    await page.setViewportSize(viewport);
    await page.goto("/practice?scenario=base-crowd-755");
    await expect(page.getByTestId("match-table")).toBeVisible();
    const geo = await handGeometry(page);
    expect(geo.scroll.height, `${size}: no vertical scroll`).toBeLessThanOrEqual(
      geo.viewport.height + 0.5,
    );
    expect(geo.scroll.width, `${size}: no horizontal scroll`).toBeLessThanOrEqual(
      geo.viewport.width + 0.5,
    );
    expect(geo.hand, `${size}: hand dock`).not.toBeNull();
    expectInsideViewport(geo.hand!, geo.viewport, `${size}: hand dock`);
    for (const [chromeIndex, chrome] of geo.chrome.entries()) {
      expect(overlaps(geo.hand!, chrome), `${size}: hand dock clear of chrome ${chromeIndex}`).toBe(
        false,
      );
    }
    if (geo.rail !== null && geo.rail.height > 1 && geo.rail.width > geo.rail.height) {
      expect(
        geo.hand!.y + geo.hand!.height,
        `${size}: hand dock above the rail`,
      ).toBeLessThanOrEqual(geo.rail.y + 0.5);
    }
    expect(geo.battlefields, `${size}: battlefields`).not.toBeNull();
    expect(geo.battlefields!.height, `${size}: battlefield height`).toBeGreaterThanOrEqual(100);
    expectInsideViewport(geo.battlefields!, geo.viewport, `${size}: battlefields`);
    expect(geo.base, `${size}: Base`).not.toBeNull();
    expectInsideViewport(geo.base!, geo.viewport, `${size}: Base`);
    expect(geo.base!.y + geo.base!.height, `${size}: Base above the hand`).toBeLessThanOrEqual(
      geo.hand!.y + 0.5,
    );
    const base = page.locator('[data-testid="match-table"] [aria-label="Your Base"]');
    await expect(base.locator("li")).toHaveCount(14);
  });
}

test("desktop 1440x900 dark/light: hand and crowded Base stay within the viewport", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop viewport");
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const theme of ["dark", "light"] as const) {
    await page.goto("/practice?scenario=base-crowd-755");
    await expect(page.getByTestId("match-table")).toBeVisible();
    await page.locator("html").evaluate((element, value) => {
      element.setAttribute("data-theme", value);
    }, theme);
    await page.waitForTimeout(100);
    const geo = await handGeometry(page);
    const label = `desktop ${theme}`;
    expect(geo.scroll.height, `${label}: no vertical scroll`).toBeLessThanOrEqual(
      geo.viewport.height + 0.5,
    );
    expect(geo.scroll.width, `${label}: no horizontal scroll`).toBeLessThanOrEqual(
      geo.viewport.width + 0.5,
    );
    expect(geo.hand, `${label}: hand`).not.toBeNull();
    expectInsideViewport(geo.hand!, geo.viewport, `${label}: hand`);
    expect(geo.battlefields, `${label}: battlefields`).not.toBeNull();
    expect(geo.battlefields!.height, `${label}: battlefield height`).toBeGreaterThanOrEqual(100);
    for (const [index, card] of geo.cards.entries()) {
      expectInsideViewport(card.box, geo.viewport, `${label}: card ${index}`);
    }
  }
});
