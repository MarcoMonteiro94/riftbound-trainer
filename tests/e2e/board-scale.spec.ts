import { expect, test, type Page } from "@playwright/test";
import { useClassicMainButton } from "./helpers";

test.beforeEach(async ({ page }) => {
  await useClassicMainButton(page);
});

// #597, #642: the desktop board is the RiftAtlas 1440x900 board (spec §3.2) drawn at
// one logical size and scaled whole to the space beside the native 248px side panel:
// smaller on a laptop, larger on a big screen. Every board size is the 1440 one times
// that scale. Never scrolls.
type Ref = {
  readonly width: number;
  readonly height: number;
  readonly card: number;
  readonly bf: readonly [number, number];
  readonly panel: number;
};

const REFERENCE: readonly Ref[] = [
  { width: 1280, height: 720, card: 82.75, bf: [451, 291], panel: 248 },
  { width: 1440, height: 900, card: 82.75, bf: [451, 291], panel: 248 },
  { width: 1920, height: 1080, card: 82.75, bf: [451, 291], panel: 248 },
  { width: 2560, height: 1440, card: 82.75, bf: [451, 291], panel: 248 },
];

async function measure(page: Page) {
  return page.evaluate(() => {
    const box = (el: Element | null) => {
      if (el === null) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    const table = document.querySelector<HTMLElement>('[data-testid="table"]')!;
    const scrolling = document.scrollingElement!;
    const endTurn = [...document.querySelectorAll("button")].find((b) =>
      /end turn/i.test(b.textContent ?? ""),
    );
    return {
      // The board's paint scale: its on-screen width over its layout width.
      scale: table.getBoundingClientRect().width / table.offsetWidth,
      // The variable is a max()/min() expression; a probe resolves it to pixels.
      card: (() => {
        const probe = document.createElement("div");
        probe.style.cssText = "position:absolute;visibility:hidden;width:var(--card-width)";
        table.append(probe);
        const width = probe.getBoundingClientRect().width;
        probe.remove();
        return width;
      })(),
      scroll: { h: scrolling.scrollHeight, w: scrolling.scrollWidth },
      viewport: { h: window.innerHeight, w: window.innerWidth },
      panel: box(document.querySelector('[data-area="panel"]')),
      battlefields: [...document.querySelectorAll('[data-area="battlefield"]')].map(box),
      bfArt: box(document.querySelector('[data-area="battlefield"] [data-bf-art]')),
      legend: box(
        document.querySelector('[data-area="you"] [aria-label="Your Legend"] [role="img"]'),
      ),
      handCard: box(document.querySelector('[data-area="hand"] [data-card-id]')),
      endTurn: box(endTurn ?? null),
      track: box(document.querySelector('[data-testid="score-track-you"]')),
      opponentRow: box(document.querySelector('[data-area="opponent"] > :first-child')),
      yourRow: box(document.querySelector('[data-area="you"] > :first-child')),
    };
  });
}

const near = (actual: number, expected: number, tolerance: number) =>
  Math.abs(actual - expected) / expected <= tolerance;

test("#597: desktop board sizes match the reference and scale with the screen", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
  test.setTimeout(90_000);
  const seen: { card: number; bfArt: number; endTurn: number; track: number }[] = [];
  for (const ref of REFERENCE) {
    const label = `${ref.width}x${ref.height}`;
    await page.setViewportSize({ width: ref.width, height: ref.height });
    await page.goto("/practice?scenario=occupied-battlefield");
    await expect(page.locator('[data-testid="match-table"]')).toBeVisible();
    // The canvas scale lands once the field is measured.
    await expect(page.locator("[data-canvas]")).toHaveCount(1);
    const m = await measure(page);

    expect(m.scroll.h, `${label}: vertical scroll`).toBeLessThanOrEqual(m.viewport.h);
    expect(m.scroll.w, `${label}: horizontal scroll`).toBeLessThanOrEqual(m.viewport.w);
    const k = m.scale;
    if (ref.height === 900) expect(k, `${label}: 1:1`).toBeCloseTo(1, 2);
    if (ref.height < 900) expect(k, `${label}: shrinks`).toBeLessThan(1);
    if (ref.height > 900) expect(k, `${label}: grows`).toBeGreaterThan(1);
    expect(near(m.card, ref.card * k, 0.02), `${label}: card width ${m.card}`).toBe(true);

    // Two battlefields of the reference height (a wider screen gives them more width),
    // 8px apart, all times the scale.
    expect(m.battlefields).toHaveLength(2);
    for (const bf of m.battlefields) {
      expect(bf!.width / k, `${label}: bf width ${bf!.width}`).toBeGreaterThanOrEqual(
        ref.bf[0] * 0.97,
      );
      expect(near(bf!.height, ref.bf[1] * k, 0.03), `${label}: bf height ${bf!.height}`).toBe(true);
    }
    const [left, right] = m.battlefields as { x: number; width: number }[];
    expect(Math.round((right!.x - (left!.x + left!.width)) / k), `${label}: bf gap`).toBe(8);

    // Board cards use the card width; the battlefield card is about 1.6 cards wide.
    expect(near(m.legend!.width, m.card, 0.05), `${label}: legend width`).toBe(true);
    // #699: hand cards are 10% larger than the placed ones.
    expect(near(m.handCard!.width, m.card * 1.1, 0.08), `${label}: hand card width`).toBe(true);
    expect(near(m.bfArt!.width, m.card * 1.6, 0.06), `${label}: bf card width`).toBe(true);

    // The side panel is native: 248px on every desktop.
    expect(near(m.panel!.width, ref.panel, 0.02), `${label}: panel ${m.panel!.width}`).toBe(true);

    // End Turn is 127x54 at 1440 and keeps those proportions.
    expect(m.endTurn, `${label}: End Turn`).not.toBeNull();
    expect(m.endTurn!.width / m.endTurn!.height).toBeGreaterThan(2);

    // #699: the whole hand is on screen, no bleed past the bottom edge.
    expect(m.handCard!.y + m.handCard!.height, `${label}: hand on screen`).toBeLessThanOrEqual(
      m.viewport.h,
    );

    // Both bands touch the battlefields: no dead strip between them (in board px).
    const top = m.battlefields[0]!;
    const above = top.y - (m.opponentRow!.y + m.opponentRow!.height);
    const below = m.yourRow!.y - (top.y + top.height);
    expect(above / k, `${label}: gap above the battlefields`).toBeLessThanOrEqual(8);
    expect(below / k, `${label}: gap below the battlefields`).toBeLessThanOrEqual(8);
    seen.push({
      card: m.card,
      bfArt: m.bfArt!.width,
      endTurn: m.endTurn!.width,
      track: m.track!.height,
    });
  }
  // 2560x1440 is not a centred 1440 board: every size grows with the screen.
  const at1440 = seen[1]!;
  const at2560 = seen[3]!;
  for (const key of ["card", "bfArt", "endTurn", "track"] as const) {
    expect(at2560[key] / at1440[key], `2560 vs 1440: ${key} grows`).toBeGreaterThan(1.45);
  }
});
