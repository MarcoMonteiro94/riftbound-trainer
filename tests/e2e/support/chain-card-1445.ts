import path from "node:path";
import { expect, type Page } from "@playwright/test";

/** #1445: os quatro tamanhos de desktop da issue. */
export const DESKTOP_SIZES = [
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1300 },
] as const;

/** Pontos dos battlefields cobertos pela Chain e itens do painel cortados. */
function measure() {
  const panel = document.querySelector('[data-area="panel"]')!;
  const chain = panel.querySelector('section[aria-label="Chain"]')!;
  const band = document.querySelector('[data-testid="main-action-band"]')!;
  let covering = 0;
  for (const battlefield of document.querySelectorAll('[data-area="battlefield"]')) {
    const box = battlefield.getBoundingClientRect();
    for (let x = box.left + 2; x < box.right; x += 8) {
      for (let y = box.top + 2; y < box.bottom; y += 8) {
        const hit = document.elementFromPoint(x, y);
        if (hit !== null && (band.contains(hit) || chain.contains(hit))) covering += 1;
      }
    }
  }
  // Rows never cross the large art nor the log's buttons.
  const art = chain.querySelector("li button")?.getBoundingClientRect();
  const rows = [...chain.querySelectorAll('[aria-label="Chain items"] > li')];
  const buttons = [
    ...panel.querySelectorAll('[data-testid="log-section"] [role="toolbar"] button'),
  ];
  const crosses = (a: DOMRect, b: DOMRect) =>
    b.width > 1 &&
    b.height > 1 &&
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  let crossing = 0;
  if (chain.getAttribute("data-large") === "true") {
    for (const [index, row] of rows.entries()) {
      const box = row.getBoundingClientRect();
      if (index > 0 && art !== undefined && crosses(box, art)) crossing += 1;
      const resolves = rows[0]!.querySelector("p")?.getBoundingClientRect();
      if (index > 0 && resolves !== undefined && crosses(box, resolves)) crossing += 1;
      for (const button of buttons) {
        if (crosses(box, button.getBoundingClientRect())) crossing += 1;
      }
    }
  }
  const limit = panel.getBoundingClientRect();
  const clipped: string[] = [];
  for (const element of panel.querySelectorAll(
    'section[aria-label="Chain"] li, section[aria-label="Chain"] p, [data-testid="turn-log"], [data-testid="bug-report-panel-button"]',
  )) {
    const box = element.getBoundingClientRect();
    if (box.height < 2 || box.bottom > limit.bottom + 1 || box.right > limit.right + 1) {
      clipped.push(element.textContent?.slice(0, 30) || element.getAttribute("data-testid") || "?");
    }
  }
  const last = [...panel.querySelectorAll('[data-testid="turn-log"] li')].at(-1);
  const lastBox = last?.getBoundingClientRect();
  const lastVisible =
    last !== undefined &&
    lastBox !== undefined &&
    last.contains(document.elementFromPoint(lastBox.left + 10, lastBox.bottom - 4));
  return {
    crossing,
    logHeight: panel.querySelector('[data-testid="turn-log"]')!.getBoundingClientRect().height,
    covering,
    clipped,
    lastVisible,
    chainCut: chain.scrollHeight - chain.clientHeight,
    panelCut: panel.scrollHeight - panel.clientHeight,
    pageScroll: document.documentElement.scrollHeight - window.innerHeight,
  };
}

/**
 * Em cada tamanho: nada da Chain sobre os battlefields, painel sem corte nem scroll novo e a
 * última linha do log visível. `SHOTS_DIR` guarda as capturas fora do relatório.
 */
export async function expectChainLayout(page: Page, name: string): Promise<void> {
  const original = page.viewportSize()!;
  for (const size of DESKTOP_SIZES) {
    await page.setViewportSize(size);
    const label = `${name} ${size.width}x${size.height}`;
    await expect
      .poll(async () => page.evaluate(measure), { message: label })
      .toEqual({
        crossing: 0,
        logHeight: expect.any(Number),
        covering: 0,
        clipped: [],
        lastVisible: true,
        chainCut: expect.any(Number),
        panelCut: 0,
        pageScroll: 0,
      });
    expect((await page.evaluate(measure)).chainCut, `${label}: Chain cut`).toBeLessThanOrEqual(1);
    if (size.height >= 900) {
      expect((await page.evaluate(measure)).logHeight, `${label}: log`).toBeGreaterThanOrEqual(100);
    }
    const dir = process.env.SHOTS_DIR;
    if (dir !== undefined) {
      await page.screenshot({ path: path.join(dir, `${name}-${size.width}x${size.height}.png`) });
    }
  }
  await page.setViewportSize(original);
}

export const chainPanel = (page: Page) => page.locator('section[aria-label="Chain"]');
export const chainRows = (page: Page) =>
  chainPanel(page).getByRole("list", { name: "Chain items" }).getByRole("listitem");
