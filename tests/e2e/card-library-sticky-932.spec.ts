import { expect, test, type Page } from "@playwright/test";

// A 1x1 PNG answers the Next image optimizer, so no spec touches the network.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const TOOLBAR = 'form[role="search"][aria-label="Filter cards"]';
const HEADER = '[data-testid="site-header"]';

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

interface Rect {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly height: number;
}

interface Bar {
  readonly rect: Rect;
  readonly position: string;
  readonly top: string;
  readonly zIndex: string;
  readonly backgroundColor: string;
  readonly backgroundClip: string;
  readonly opacity: string;
}

interface Hit {
  readonly x: number;
  readonly y: number;
  readonly inCard: boolean;
  readonly inHeader: boolean;
  readonly inToolbar: boolean;
  readonly tag: string;
}

interface Probe {
  readonly header: Bar;
  readonly toolbar: Bar;
  readonly cardsUnderHeader: number;
  readonly cardsUnderToolbar: number;
  readonly headerBand: Hit[];
  readonly seam: Hit[];
  readonly toolbarBand: Hit[];
}

/** The library starts with a header, sticky toolbar and grid; scroll a tile under the sticky bars. */
async function coverCardWithToolbar(page: Page): Promise<Probe> {
  await page.goto("/cards");
  await expect(page.getByTestId("card-tile").first()).toBeVisible();
  // Bring non-first-row tile's top to y=10 so it crosses the sticky topbar/toolbar seam.
  await page
    .getByTestId("card-tile")
    .nth(12)
    .evaluate((tile) => {
      const top = tile.getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, top - 10);
    });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  return page.evaluate(
    ({ headerSelector, toolbarSelector }) => {
      const headerEl = document.querySelector(headerSelector);
      const toolbarEl = document.querySelector(toolbarSelector);
      if (!headerEl || !toolbarEl) throw new Error("Missing sticky library bars");

      const rectOf = (el: Element): Rect => {
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height };
      };
      const styleOf = (el: Element): Bar => {
        const s = getComputedStyle(el);
        return {
          rect: rectOf(el),
          position: s.position,
          top: s.top,
          zIndex: s.zIndex,
          backgroundColor: s.backgroundColor,
          backgroundClip: s.backgroundClip,
          opacity: s.opacity,
        };
      };
      const hitAt = (x: number, y: number): Hit => {
        const el = document.elementFromPoint(x, y);
        return {
          x,
          y,
          inCard: Boolean(el?.closest('[data-testid="card-tile"]')),
          inHeader: Boolean(el?.closest(headerSelector)),
          inToolbar: Boolean(el?.closest(toolbarSelector)),
          tag: el?.tagName.toLowerCase() ?? "none",
        };
      };

      const header = styleOf(headerEl);
      const toolbar = styleOf(toolbarEl);
      const tiles = [...document.querySelectorAll('[data-testid="card-tile"]')];
      const overlaps = (tile: Element, box: Rect) => {
        const r = tile.getBoundingClientRect();
        return r.bottom > box.top && r.top < box.bottom && r.right > box.left && r.left < box.right;
      };

      const xs = (box: Rect) => {
        const inset = Math.min(8, (box.right - box.left) / 4);
        return [box.left + inset, (box.left + box.right) / 2, box.right - inset].filter(
          (x) => x >= 0 && x <= window.innerWidth,
        );
      };

      const headerXs = xs(header.rect);
      const toolbarXs = xs(toolbar.rect);
      const band = (columns: readonly number[], ys: readonly number[]) =>
        ys.flatMap((y) => columns.map((x) => hitAt(x, y)));

      const seamYs =
        toolbar.position === "sticky"
          ? [
              header.rect.bottom - 1,
              header.rect.bottom,
              header.rect.bottom + 0.5,
              header.rect.bottom + 1,
            ]
          : [];
      const toolbarYs =
        toolbar.position === "sticky" ? [toolbar.rect.top + 2, toolbar.rect.bottom - 2] : [];
      const headerYs = [10, header.rect.bottom - 2, header.rect.bottom - 1];

      return {
        header,
        toolbar,
        cardsUnderHeader: tiles.filter((tile) => overlaps(tile, header.rect)).length,
        cardsUnderToolbar: tiles.filter((tile) => overlaps(tile, toolbar.rect)).length,
        headerBand: band(headerXs, headerYs),
        seam: band(toolbarXs, seamYs),
        toolbarBand: band(toolbarXs, toolbarYs),
      };
    },
    { headerSelector: HEADER, toolbarSelector: TOOLBAR },
  );
}

const isOpaque = (color: string): boolean => {
  if (/^rgb\(\d+, \d+, \d+\)$/.test(color)) return true;
  const alpha = color.match(/^rgba\([^)]*,\s*([\d.]+)\)$/);
  return alpha !== null && Number(alpha[1]) === 1;
};

function expectOpaqueBar(bar: Bar): void {
  expect(bar.opacity).toBe("1");
  expect(bar.backgroundClip).toBe("border-box");
  expect(isOpaque(bar.backgroundColor), `opaque background, got ${bar.backgroundColor}`).toBe(true);
}

const isCovered = (hit: Hit): boolean => !hit.inCard && (hit.inHeader || hit.inToolbar);

test("scrolling /cards never shows a card between the sticky topbar and toolbar", async ({
  page,
}) => {
  const probe = await coverCardWithToolbar(page);
  const mobile = (page.viewportSize()?.width ?? 1440) < 720;

  expect(probe.header.position).toBe("sticky");
  expect(probe.header.rect.top).toBe(0);
  expectOpaqueBar(probe.header);
  expect(probe.cardsUnderHeader).toBeGreaterThan(0);

  // The header band over cards is always the opaque topbar, never card art.
  expect(probe.headerBand.length).toBeGreaterThan(0);
  for (const hit of probe.headerBand) {
    expect(hit.inHeader, `header band at ${hit.x},${hit.y} hit ${hit.tag}`).toBe(true);
    expect(isCovered(hit), `header band at ${hit.x},${hit.y} hit ${hit.tag}`).toBe(true);
  }

  if (mobile) {
    // Phones keep the filters collapsed in flow; only the topbar is sticky (#283).
    expect(probe.toolbar.position).toBe("static");
    return;
  }

  expect(probe.toolbar.position).toBe("sticky");
  expect(probe.toolbar.rect.top).toBe(probe.header.rect.bottom);
  // No gap: the sticky top offset is the real topbar height (--topbar-height).
  expect(probe.toolbar.top).toBe(`${probe.header.rect.height}px`);
  const toolbarZ = Number(probe.toolbar.zIndex);
  expect(toolbarZ).toBeGreaterThan(0);
  expect(Number(probe.header.zIndex)).toBeGreaterThan(toolbarZ);
  expectOpaqueBar(probe.toolbar);
  expect(probe.cardsUnderToolbar).toBeGreaterThan(0);

  for (const hit of [...probe.seam, ...probe.toolbarBand]) {
    expect(isCovered(hit), `covered point at ${hit.x},${hit.y} hit ${hit.tag}`).toBe(true);
  }
});
