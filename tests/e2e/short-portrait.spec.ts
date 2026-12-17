import { expect, test, type Page } from "@playwright/test";

// R455: on a short portrait phone (Chrome Android, 412 wide and 700-780 tall) the battlefields
// keep their full height between the two tracks. Since #581 the battlefield row was
// `minmax(0, 1fr)`, so below about 800px it collapsed and your track, plate and End Turn rode
// over the battlefield cards. Now the row never shrinks under `--bf-h`; under 800px tall the card
// unit shrinks to fit the budget instead, and under 760px the opponent's hand shows its lower part.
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
  { width: 412, height: 780 },
  { width: 412, height: 700 },
  { width: 390, height: 700 },
  { width: 375, height: 667 },
  { width: 360, height: 690 },
  { width: 360, height: 740 },
  { width: 390, height: 844 },
];

const PAGES = [
  {
    name: "match",
    url: "/practice?scenario=incinerate&vs=bot",
    ready: '[data-testid="match-table"]',
  },
  {
    name: "crowded",
    url: "/dev/table?scenario=crowded-battlefield",
    ready: '[data-testid="table"]',
  },
];

async function measure(page: Page) {
  return page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, height: r.height };
    };
    const table = document.querySelector('[data-testid="table"]')!;
    const probe = document.createElement("div");
    probe.style.height = "var(--bf-h)";
    probe.style.position = "absolute";
    table.appendChild(probe);
    const bfMin = probe.getBoundingClientRect().height;
    probe.remove();
    const handCards = [...document.querySelectorAll('[data-area="hand"] li')].map(
      (el) => el.getBoundingClientRect().bottom,
    );
    return {
      bfMin,
      battlefields: rect('[aria-label="Battlefields"]'),
      trackOpponent: rect('[data-testid="score-track-opponent"]'),
      trackYou: rect('[data-testid="score-track-you"]'),
      plate: rect('[data-testid="player-plate-you"]'),
      endTurn: rect('[data-testid="chain-action"]'),
      rail: rect('[data-testid="board-rail"]'),
      handBottom: handCards.length ? Math.max(...handCards) : null,
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    };
  });
}

for (const viewport of VIEWPORTS) {
  for (const target of PAGES) {
    const size = `${viewport.width}x${viewport.height}`;
    test(`short portrait ${size} ${target.name}: your band stays under the battlefields`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== "mobile", "phone layout");
      await page.setViewportSize(viewport);
      await page.goto(target.url);
      await expect(page.locator(target.ready)).toBeVisible();
      const m = await measure(page);

      expect(m.scrollHeight, "no vertical scroll").toBeLessThanOrEqual(m.innerHeight);
      const bf = m.battlefields!;
      expect(bf.height, "battlefields keep --bf-h").toBeGreaterThanOrEqual(m.bfMin - 1);
      expect(bf.height, "battlefields hold a placed card row each side").toBeGreaterThanOrEqual(
        120,
      );
      expect(bf.top, "opponent track above the battlefields").toBeGreaterThanOrEqual(
        m.trackOpponent!.bottom - 0.5,
      );
      expect(bf.bottom, "your track under the battlefields").toBeLessThanOrEqual(
        m.trackYou!.top + 0.5,
      );
      expect(bf.bottom, "your plate under the battlefields").toBeLessThanOrEqual(
        m.plate!.top + 0.5,
      );
      if (m.endTurn) {
        expect(m.endTurn.top, "End Turn under the battlefields").toBeGreaterThanOrEqual(
          bf.bottom - 0.5,
        );
        expect(m.endTurn.height, "End Turn is a touch target").toBeGreaterThanOrEqual(44);
        expect(m.endTurn.bottom, "End Turn on screen").toBeLessThanOrEqual(m.innerHeight);
      }
      if (m.rail && m.handBottom !== null) {
        // The fanned hand may tuck a corner under the rail's glass, never a card row.
        expect(m.handBottom, "hand above the bottom rail").toBeLessThanOrEqual(m.rail.top + 12);
      }
    });
  }
}
