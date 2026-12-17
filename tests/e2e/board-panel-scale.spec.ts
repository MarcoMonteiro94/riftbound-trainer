import { expect, test, type Page } from "@playwright/test";

// #628: past 1440x900 the side panel's text and spacing grow with the board (the
// rail's own clamp, 248px to 360px), the hover preview grows like the cards, and
// the first-match tip never draws its line across a battlefield or covers the
// turn's actions. No viewport scrolls.

const coach = (page: Page) => page.getByTestId("coach-mark");

async function settle(page: Page, scenario: string) {
  await page.goto(`/practice?scenario=${scenario}`);
  await expect(page.getByTestId("match-table")).toBeVisible();
  await expect(coach(page)).not.toHaveAttribute("data-state", "measuring");
  await page.waitForTimeout(300);
}

async function panel(page: Page) {
  return page.evaluate(() => {
    const box = (el: Element | null) => {
      if (el === null) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom };
    };
    const scroller = document.scrollingElement!;
    const area = document.querySelector('[data-area="panel"]');
    return {
      panel: box(area),
      header: box(document.querySelector('[data-testid="match-header"]')),
      sections: [...(area?.children ?? [])].map(box),
      scrolls: scroller.scrollHeight > innerHeight || scroller.scrollWidth > innerWidth,
    };
  });
}

test("#628: the side panel scales with the rail and the board never scrolls", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  test.setTimeout(90_000);
  const heads: Record<string, number> = {};
  for (const [width, height] of [
    [1280, 720],
    [1440, 900],
    [1920, 1080],
    [2560, 1440],
    [390, 844],
    [844, 390],
  ] as const) {
    const label = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    await settle(page, "spell-on-chain");
    const m = await panel(page);
    expect(m.scrolls, `${label}: page scrolls`).toBe(false);
    if (width < 1280) continue;
    heads[label] = m.header!.height;
    // The header keeps its 246px proportions inside the rail.
    expect(m.header!.width / m.header!.height, `${label}: header ratio`).toBeCloseTo(246 / 156, 1);
    // Every section stays inside the rail: zoom never pushes one past its edge.
    for (const section of m.sections) {
      if (section === null || section.width === 0) continue;
      expect(section.width, `${label}: section width`).toBeLessThanOrEqual(m.panel!.width + 1);
    }
  }
  expect(heads["1280x720"]).toBeCloseTo(156, 0);
  expect(heads["1440x900"]).toBeCloseTo(156, 0);
  // The rail is 297.6px at 1920x1080 and 360px at 2560x1440: 1.2x and 1.45x of 248.
  expect(heads["1920x1080"]! / 156).toBeCloseTo(297.6 / 248, 1);
  expect(heads["2560x1440"]! / 156).toBeCloseTo(360 / 248, 1);
});

test("#628: the hover preview grows with the cards past 1440x900", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "hover, desktop only");
  const widths: number[] = [];
  for (const [width, height] of [
    [1440, 900],
    [2560, 1440],
  ] as const) {
    await page.setViewportSize({ width, height });
    await settle(page, "main-phase");
    await page.locator('[data-area="hand"] [data-card-id]').first().hover();
    const preview = page.getByTestId("card-preview");
    await expect(preview).toBeVisible();
    widths.push((await preview.boundingBox())!.width);
    await page.mouse.move(0, 0);
  }
  expect(widths[0]).toBeCloseTo(260, 0);
  // --card-width grows 1.6x from 1440x900 to 2560x1440; the preview grows with it.
  expect(widths[1]! / widths[0]!).toBeGreaterThan(1.5);
  expect(widths[1]! / widths[0]!).toBeLessThan(1.7);
});

/** Battlefields the tip's line crosses, and turn controls under the tip card. */
async function tipAudit(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector('[data-testid="coach-mark"]');
    const state = root?.getAttribute("data-state") ?? null;
    const crossed: string[] = [];
    const covered: string[] = [];
    const line = root?.querySelector("svg polyline");
    const points = (line?.getAttribute("points") ?? "")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p.split(",").map(Number) as [number, number]);
    const end = points[points.length - 1];
    for (const bf of document.querySelectorAll<HTMLElement>('[data-area="battlefield"]')) {
      const r = bf.getBoundingClientRect();
      // The line may end inside the battlefield it talks about.
      if (end && end[0] >= r.left && end[0] <= r.right && end[1] >= r.top && end[1] <= r.bottom)
        continue;
      for (let i = 1; i < points.length; i++) {
        const [x1, y1] = points[i - 1]!;
        const [x2, y2] = points[i]!;
        // Sample the segment: any point well inside the box is a crossing.
        for (let t = 0; t <= 1; t += 0.02) {
          const x = x1 + (x2 - x1) * t;
          const y = y1 + (y2 - y1) * t;
          if (x > r.left + 2 && x < r.right - 2 && y > r.top + 2 && y < r.bottom - 2) {
            crossed.push(bf.getAttribute("aria-label") ?? "battlefield");
            t = 2;
            i = points.length;
          }
        }
      }
    }
    const card = root?.querySelector<HTMLElement>('[data-testid="onboarding-tip"]');
    if (card && state === "placed") {
      const a = card.getBoundingClientRect();
      for (const el of document.querySelectorAll<HTMLElement>(
        '[data-area="turn-actions"], [data-testid="phase-label"]',
      )) {
        const b = el.getBoundingClientRect();
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (x > 1 && y > 1) covered.push(el.dataset.area ?? el.dataset.testid ?? "?");
      }
    }
    return { state, crossed, covered };
  });
}

test("#628: the first-match tip keeps its line off the battlefields and the turn controls clear", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  test.setTimeout(90_000);
  for (const [width, height] of [
    [1280, 720],
    [1440, 900],
    [1920, 1080],
    [2560, 1440],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const scenario of ["occupied-battlefield", "main-phase", "opening"]) {
      await settle(page, scenario);
      const where = `${scenario} at ${width}x${height}`;
      await expect
        .poll(
          async () => {
            const { crossed, covered } = await tipAudit(page);
            return { crossed, covered };
          },
          { message: where, timeout: 3_000 },
        )
        .toEqual({ crossed: [], covered: [] });
    }
  }
});

// #630: the opponent's cards (base, legend, champion, runes, battlefield units,
// battlefield art, piles) render upright for the viewer; only the zones mirror.
test("#630: the opponent's cards are upright, never turned 180 degrees", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  test.setTimeout(60_000);
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const scenario of ["occupied-battlefield", "screenshot-combat"]) {
      await settle(page, scenario);
      const turned = await page.evaluate(() => {
        // The angle an element's own transform turns it by, in degrees.
        const angle = (el: Element) => {
          const t = getComputedStyle(el).transform;
          const m = t
            .match(/matrix\(([^)]+)\)/)?.[1]
            ?.split(",")
            .map(Number);
          return m ? Math.round((Math.atan2(m[1]!, m[0]!) * 180) / Math.PI) : 0;
        };
        const opponent = document.querySelector('[data-area="opponent"]');
        const owned = [
          ...(opponent?.querySelectorAll("[data-card-id], [role='img'], [data-pile] *") ?? []),
          ...document.querySelectorAll('[data-area="battlefield"] [data-card-id]'),
          ...document.querySelectorAll("[data-bf-art] *"),
        ];
        // Exhausted is a quarter turn, the same for both players; upside down is never allowed.
        return owned
          .map((el) => ({ el, a: Math.abs(angle(el)) }))
          .filter(({ a }) => a > 100)
          .map(({ el, a }) => `${el.getAttribute("aria-label") ?? el.tagName} ${a}deg`);
      });
      expect(turned, `${scenario} at ${width}x${height}`).toEqual([]);
    }
  }
});
