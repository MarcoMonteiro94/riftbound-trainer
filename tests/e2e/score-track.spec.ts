import { expect, test, type Page } from "@playwright/test";

// #507: the score track is a two-column zig-zag (one row on a portrait phone) with a
// line in the player's colour from 0 to the current score, and in landscape it has its
// own room on the board.
const TABLE = '[data-testid="match-table"]';

async function open(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto("/practice?scenario=incinerate");
  await expect(page.locator(TABLE)).toBeVisible();
}

async function trackGeometry(page: Page, side: "you" | "opponent") {
  return page.evaluate((side) => {
    const track = document.querySelector<HTMLElement>(`[data-testid="score-track-${side}"]`)!;
    const nodes = [...track.querySelectorAll<HTMLElement>("[data-node]")].map((node) => {
      const box = node.getBoundingClientRect();
      return {
        index: Number(node.dataset.node),
        state: node.dataset.state,
        x: box.left + box.width / 2,
        y: box.top + box.height / 2,
      };
    });
    const line = [...track.querySelectorAll<SVGPolylineElement>('[data-testid="score-line"]')].find(
      (el) => el.closest("svg")!.getBoundingClientRect().width > 0,
    )!;
    const style = getComputedStyle(line);
    return {
      points: Number(track.dataset.points),
      nodes,
      reached: Number(line.dataset.reached),
      dash: style.strokeDasharray,
      stroke: style.stroke,
      transition: style.transitionDuration,
    };
  }, side);
}

test("desktop: zig-zag tracks, mirrored, with the line in the player's colour", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop layout");
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
  ] as const) {
    await open(page, width, height);
    const label = `${width}x${height}`;
    const you = await trackGeometry(page, "you");
    const opponent = await trackGeometry(page, "opponent");
    expect(you.nodes, label).toHaveLength(9);
    expect(opponent.nodes, label).toHaveLength(9);

    // Local: 0 at the bottom, 8 on top; the columns alternate node by node.
    const y = (track: typeof you, index: number) => track.nodes[index]!.y;
    const x = (track: typeof you, index: number) => track.nodes[index]!.x;
    expect(y(you, 8), label).toBeLessThan(y(you, 0));
    expect(x(you, 1), label).toBeGreaterThan(x(you, 0));
    expect(x(you, 2), label).toBeCloseTo(x(you, 0), 0);
    for (let index = 1; index <= 8; index += 1) {
      expect(y(you, index), `${label} you ${index}`).toBeLessThan(y(you, index - 1));
    }
    // Opponent: the same track turned 180° — 0 on top, in the right column.
    expect(y(opponent, 0), label).toBeLessThan(y(opponent, 8));
    expect(x(opponent, 0), label).toBeGreaterThan(x(opponent, 1));

    // Reached nodes fill, the current one is marked, the line covers 0..score.
    for (const track of [you, opponent]) {
      expect(track.points, label).toBeGreaterThan(0);
      for (const node of track.nodes) {
        const expected =
          node.index === track.points ? "now" : node.index < track.points ? "past" : "ahead";
        expect(node.state, `${label} node ${node.index}`).toBe(expected);
      }
      expect(track.reached, label).toBe(track.points);
      expect(track.dash.split(/[ ,]+/)[0], label).toMatch(new RegExp(`^${track.points}(px)?$`));
      expect(parseFloat(track.transition), label).toBeGreaterThan(0);
    }
    expect(you.stroke, label).not.toBe(opponent.stroke);
  }
});

test("reduced motion: the line and the nodes do not animate", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one pass is enough");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, 1440, 900);
  const you = await trackGeometry(page, "you");
  expect(parseFloat(you.transition)).toBe(0);
});

test("portrait phone: one row per player, 0 on the left", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone layout");
  for (const [width, height] of [
    [390, 844],
    [360, 740],
  ] as const) {
    await open(page, width, height);
    for (const side of ["you", "opponent"] as const) {
      const track = await trackGeometry(page, side);
      const label = `${width}x${height} ${side}`;
      expect(track.nodes, label).toHaveLength(9);
      for (let index = 1; index <= 8; index += 1) {
        expect(track.nodes[index]!.y, label).toBeCloseTo(track.nodes[0]!.y, 0);
        expect(track.nodes[index]!.x, label).toBeGreaterThan(track.nodes[index - 1]!.x);
      }
      expect(track.reached, label).toBe(track.points);
      const right = Math.max(...track.nodes.map((node) => node.x));
      expect(right, label).toBeLessThan(width);
    }
  }
});

test("844x390: each track has its own room and overlaps no zone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewport pass");
  await open(page, 844, 390);
  const result = await page.evaluate((TABLE) => {
    const root = document.querySelector<HTMLElement>(TABLE)!;
    const overlaps: string[] = [];
    for (const side of ["you", "opponent"]) {
      const track = root.querySelector<HTMLElement>(`[data-testid="score-track-${side}"]`)!;
      const t = track.getBoundingClientRect();
      const others = root.querySelectorAll<HTMLElement>(
        '[data-area], section, button, [role="img"], h3, p',
      );
      for (const el of others) {
        if (el.contains(track) || track.contains(el)) continue;
        // The landscape panel is a full-board overlay that only places its children.
        if (el.dataset.area === "panel") continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const style = getComputedStyle(el);
        if (style.visibility === "hidden" || style.display === "none") continue;
        const x = Math.min(t.right, r.right) - Math.max(t.left, r.left);
        const y = Math.min(t.bottom, r.bottom) - Math.max(t.top, r.top);
        if (x > 1 && y > 1) {
          overlaps.push(
            `${side} × ${el.dataset.area ?? el.dataset.testid ?? el.getAttribute("aria-label") ?? el.tagName}`,
          );
        }
      }
      if (t.left < 0 || t.top < 0 || t.right > innerWidth || t.bottom > innerHeight) {
        overlaps.push(`${side} off screen`);
      }
    }
    const scrolling = document.scrollingElement!;
    return {
      overlaps,
      scroll: [scrolling.scrollHeight - innerHeight, scrolling.scrollWidth - innerWidth],
    };
  }, TABLE);
  expect(result.overlaps).toEqual([]);
  expect(result.scroll).toEqual([0, 0]);
});

const WIDE_LANDSCAPE = [
  [915, 412],
  [926, 428],
  [932, 430],
  [956, 440],
] as const;

type LandscapeMeasure = {
  nodeWidths: number[];
  cut: string[];
  overlaps: string[];
  cards: {
    hand: { w: number; h: number }[];
    base: { w: number; h: number }[];
    battlefield: { w: number; h: number }[];
  };
  scroll: [number, number];
};

async function measureLandscape(
  page: Page,
  scenario: string,
  width: number,
  height: number,
): Promise<LandscapeMeasure> {
  await page.setViewportSize({ width, height });
  await page.goto(`/practice?scenario=${scenario}`);
  await expect(page.locator(TABLE)).toBeVisible();
  return page.evaluate((TABLE) => {
    const root = document.querySelector<HTMLElement>(TABLE)!;
    const nodes: { side: string; rect: DOMRect }[] = [];
    for (const side of ["you", "opponent"] as const) {
      const track = root.querySelector<HTMLElement>(`[data-testid="score-track-${side}"]`)!;
      for (const node of track.querySelectorAll<HTMLElement>("[data-node]")) {
        nodes.push({ side, rect: node.getBoundingClientRect() });
      }
    }
    const cut: string[] = [];
    for (const { side, rect } of nodes) {
      if (
        rect.left < -0.5 ||
        rect.top < -0.5 ||
        rect.right > innerWidth + 0.5 ||
        rect.bottom > innerHeight + 0.5
      ) {
        cut.push(`${side} node off screen`);
      }
    }
    const overlaps: string[] = [];
    const obstacles = root.querySelectorAll<HTMLElement>(
      '[data-card-id], [data-testid^="player-plate-"], [data-pile="rune-deck"], section[aria-label*="Rune"]',
    );
    for (const el of obstacles) {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none") continue;
      const name =
        el.getAttribute("aria-label") ??
        el.dataset.testid ??
        el.dataset.cardId ??
        el.dataset.pile ??
        el.tagName;
      for (const { side, rect } of nodes) {
        const x = Math.min(rect.right, r.right) - Math.max(rect.left, r.left);
        const y = Math.min(rect.bottom, r.bottom) - Math.max(rect.top, r.top);
        if (x > 1 && y > 1) overlaps.push(`${side} × ${name}`);
      }
    }
    const sizes = (selector: string) =>
      [...root.querySelectorAll<HTMLElement>(selector)].map((el) => {
        const r = el.getBoundingClientRect();
        return { w: Math.round(r.width * 100) / 100, h: Math.round(r.height * 100) / 100 };
      });
    const cards = {
      hand: sizes('[data-area="hand"] [data-card-id]'),
      base: sizes('[data-area="you"] section[aria-label="Your Base"] [data-card-id]'),
      battlefield: sizes('[data-area="battlefield"] [data-card-id]'),
    };
    const scrolling = document.scrollingElement!;
    return {
      nodeWidths: nodes.map(({ rect }) => Math.round(rect.width * 100) / 100).sort((a, b) => a - b),
      cut,
      overlaps: [...new Set(overlaps)],
      cards,
      scroll: [scrolling.scrollWidth - innerWidth, scrolling.scrollHeight - innerHeight],
    };
  }, TABLE);
}

test("wide landscape phone: same 14px track and cards as 844x390, nothing cut or covered", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewport pass");
  for (const scenario of ["main-phase", "annie-ready-runes-late", "base-fan-1244"] as const) {
    const baseline = await measureLandscape(page, scenario, 844, 390);
    expect(baseline.scroll, `${scenario} 844x390 scroll`).toEqual([0, 0]);
    for (const [width, height] of WIDE_LANDSCAPE) {
      const label = `${scenario} ${width}x${height}`;
      const result = await measureLandscape(page, scenario, width, height);
      expect(result.nodeWidths, `${label} node count`).toHaveLength(18);
      expect(result.nodeWidths, `${label} nodes same size as 844x390`).toEqual(baseline.nodeWidths);
      expect(result.cut, `${label} cut nodes`).toEqual([]);
      expect(result.overlaps, `${label} covered nodes`).toEqual([]);
      expect(result.scroll, `${label} scroll`).toEqual([0, 0]);
      expect(result.cards, `${label} cards same size as 844x390`).toEqual(baseline.cards);
    }
  }
});
