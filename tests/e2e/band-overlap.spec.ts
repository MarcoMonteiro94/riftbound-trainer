import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton, waitForBoard } from "./helpers";

// #501: the board bands never draw over each other. Battlefields and their titles,
// rune rows with their label, legend, champion, base, piles, hands, score tracks
// and the bot status are compared pairwise, in the five target viewports, in the
// audit states, with and without the bot ("Bot's last action" visible).
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

const TABLE = '[data-testid="match-table"]';

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
] as const;

const SCENARIOS = [
  "opening",
  "main-phase",
  "screenshot-combat",
  "showdown",
  "assign-damage",
  "screenshot-decision",
  "decision-choose-objects",
  "incinerate",
  "spell-on-chain",
  "opponent-turn",
] as const;

type Report = { scroll: string | null; overlaps: string[]; clippedLabels: string[] };

/** Regions of the board, each the visible union of its descendants. */
async function bandReport(page: Page): Promise<Report> {
  return page.evaluate(() => {
    const clips = (style: CSSStyleDeclaration) =>
      style.overflowX !== "visible" || style.overflowY !== "visible";
    type Box = { left: number; top: number; right: number; bottom: number };
    // The part of `el` that is painted: its box cut by every clipping ancestor.
    const visibleBox = (el: Element): Box | null => {
      const b = el.getBoundingClientRect();
      const box = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
        if (!clips(getComputedStyle(p))) continue;
        const pb = p.getBoundingClientRect();
        box.left = Math.max(box.left, pb.left);
        box.top = Math.max(box.top, pb.top);
        box.right = Math.min(box.right, pb.right);
        box.bottom = Math.min(box.bottom, pb.bottom);
      }
      return box.right - box.left >= 1 && box.bottom - box.top >= 1 ? box : null;
    };
    // Hidden, or a fixed overlay (preview, popover) inside the region: not part of it.
    const shown = (el: Element, root: Element) => {
      for (let p: Element | null = el; p && p !== root.parentElement; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.display === "none" || s.visibility === "hidden" || s.opacity === "0") return false;
        if (p !== root && s.position === "fixed") return false;
      }
      return true;
    };
    const regions: { name: string; el: Element; box: Box }[] = [];
    const add = (name: string, el: Element | null | undefined) => {
      if (!el || !shown(el, el)) return;
      const own = visibleBox(el);
      if (!own) return;
      const box = { ...own };
      for (const child of el.querySelectorAll("*")) {
        if (!shown(child, el)) continue;
        const cb = visibleBox(child);
        if (!cb) continue;
        box.left = Math.min(box.left, cb.left);
        box.top = Math.min(box.top, cb.top);
        box.right = Math.max(box.right, cb.right);
        box.bottom = Math.max(box.bottom, cb.bottom);
      }
      regions.push({ name, el, box });
    };
    for (const side of ["you", "opponent"]) {
      const root = document.querySelector(`[data-testid="table"] [data-area="${side}"]`);
      if (!root) continue;
      const zone = (suffix: string) =>
        [...root.querySelectorAll("section[aria-label]")].find((s) =>
          s.getAttribute("aria-label")!.endsWith(suffix),
        );
      add(`${side} runes`, zone(": Runes"));
      add(`${side} base`, zone("Base"));
      add(`${side} legend`, zone("Legend"));
      add(`${side} champion`, zone("Champion Zone"));
      add(`${side} piles`, zone(": Piles"));
      add(`${side} hand`, zone("hand"));
    }
    document
      .querySelectorAll('[data-testid="table"] [data-area="battlefield"]')
      .forEach((bf, i) => {
        add(`battlefield ${i + 1}`, bf);
        add(`battlefield ${i + 1} title`, bf.querySelector("header"));
      });
    add("your score track", document.querySelector('[data-testid="score-track-you"]'));
    add("opponent score track", document.querySelector('[data-testid="score-track-opponent"]'));
    add("bot status", document.querySelector('[data-testid="bot-status"]'));

    const overlaps: string[] = [];
    for (let i = 0; i < regions.length; i++) {
      for (let j = i + 1; j < regions.length; j++) {
        const a = regions[i]!;
        const b = regions[j]!;
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const y = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (x > 1 && y > 1)
          overlaps.push(`${a.name} / ${b.name} ${Math.round(x)}x${Math.round(y)}`);
      }
    }
    const clippedLabels: string[] = [];
    for (const side of ["you", "opponent"]) {
      const label = document.querySelector(
        `[data-testid="table"] [data-area="${side}"] section[aria-label$=": Runes"] > h3`,
      );
      if (!label || label.getBoundingClientRect().width < 1) continue;
      const b = label.getBoundingClientRect();
      const v = visibleBox(label);
      if (
        !v ||
        v.top > b.top + 0.5 ||
        v.bottom < b.bottom - 0.5 ||
        v.left > b.left + 0.5 ||
        v.right < b.right - 0.5
      )
        clippedLabels.push(`${side} rune label`);
    }
    const d = document.documentElement;
    const scroll =
      d.scrollHeight > innerHeight || d.scrollWidth > innerWidth
        ? `${d.scrollWidth}x${d.scrollHeight}`
        : null;
    return { scroll, overlaps, clippedLabels };
  });
}

async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator(TABLE)).toBeVisible();
  // Let the board hydrate and settle its measurements before measuring.
  await waitForBoard(page);
  await page.waitForTimeout(150);
}

for (const viewport of VIEWPORTS) {
  test(`no band overlaps at ${viewport.width}x${viewport.height}, with and without the bot`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "every viewport runs in the desktop project");
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    for (const mode of ["", "&vs=bot&level=mestre"]) {
      for (const scenario of SCENARIOS) {
        await open(page, `/practice?scenario=${scenario}${mode}`);
        const label = `${viewport.width}x${viewport.height} ${scenario}${mode ? " bot" : ""}`;
        if (mode) await expect(page.getByTestId("bot-status"), label).toBeAttached();
        const report = await bandReport(page);
        expect(report.scroll, `${label}: page scroll`).toBeNull();
        expect(report.overlaps, `${label}: bands drawn over each other`).toEqual([]);
        if (viewport.width === 1440) {
          expect(report.clippedLabels, `${label}: rune label clipped`).toEqual([]);
        }
      }
    }
    // Hovering a hand card and the game-over screen keep the page still.
    await open(page, "/practice?scenario=incinerate");
    const card = page.locator('[data-area="you"] [data-area="hand"] li').first();
    await card.hover();
    expect((await bandReport(page)).scroll, "hand hover: page scroll").toBeNull();
    await clickHeaderButton(page, "Concede");
    await page.getByRole("button", { name: "Concede game" }).click();
    await expect(page.getByTestId("game-result")).toBeVisible();
    expect((await bandReport(page)).scroll, "game over: page scroll").toBeNull();
  });
}

test("the bot status sits in the match panel on desktop and in the bottom rail on phones", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "viewports are set by hand");
  const url = "/practice?scenario=opponent-turn&vs=bot&level=mestre";
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, url);
  const status = page.getByTestId("bot-status");
  await expect(
    page.getByRole("complementary", { name: "Match panel" }).getByTestId("bot-status"),
  ).toBeVisible();
  await expect(page.locator("header").getByTestId("bot-status")).toHaveCount(0);

  for (const phone of [
    { width: 390, height: 844 },
    { width: 360, height: 740 },
  ]) {
    await page.setViewportSize(phone);
    await open(page, url);
    const label = `${phone.width}x${phone.height}`;
    await expect(status, label).toBeVisible();
    const box = (await status.boundingBox())!;
    const rail = (await page.getByTestId("board-rail").boundingBox())!;
    const pills = (await page.getByTestId("board-rail").getByRole("group").first().boundingBox())!;
    expect(box.y, `${label}: status in the rail`).toBeGreaterThanOrEqual(rail.y - 1);
    expect(box.x + box.width, `${label}: status ends before the rail buttons`).toBeLessThanOrEqual(
      pills.x,
    );
    await expect(page.getByTestId("bot-speed-toggle"), label).toBeVisible();
  }

  await page.setViewportSize({ width: 844, height: 390 });
  await open(page, url);
  await expect(status).toBeHidden();
});
