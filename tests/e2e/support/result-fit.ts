import { expect, type Page } from "@playwright/test";

/** Medida do card de resultado (#1425): tudo dentro da tela, alvo 44px, sem corte. */
export interface ResultMetrics {
  readonly card: {
    readonly x: number;
    readonly y: number;
    readonly right: number;
    readonly bottom: number;
  };
  readonly actions: readonly {
    readonly text: string;
    readonly id: string;
    readonly width: number;
    readonly height: number;
    readonly inViewport: boolean;
    readonly hit: boolean;
  }[];
  readonly clipped: readonly string[];
  readonly secondaryRows: readonly {
    readonly labels: readonly string[];
    readonly filled: number;
    readonly width: number;
  }[];
  readonly doc: {
    readonly overflowX: number;
    readonly overflowY: number;
    readonly scrollY: number;
  };
  readonly viewport: { readonly width: number; readonly height: number };
}

/** `testId` é o cartão: o de um jogo ou o da série (#1488). */
export async function measureResult(page: Page, testId = "game-result"): Promise<ResultMetrics> {
  return page.evaluate((id) => {
    const root = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (root === null) throw new Error(`${id} missing`);
    const rr = root.getBoundingClientRect();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const actions: {
      text: string;
      id: string;
      width: number;
      height: number;
      inViewport: boolean;
      hit: boolean;
    }[] = [];
    for (const element of root.querySelectorAll<HTMLElement>("a[href], button")) {
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 2 || rect.height <= 2) continue;
      const cx = Math.min(viewport.width - 1, Math.max(0, rect.x + rect.width / 2));
      const cy = Math.min(viewport.height - 1, Math.max(0, rect.y + rect.height / 2));
      const hit = document.elementFromPoint(cx, cy);
      actions.push({
        text: (element.textContent ?? "").trim(),
        id: element.getAttribute("data-testid") ?? "",
        width: rect.width,
        height: rect.height,
        inViewport:
          rect.x >= -1 &&
          rect.y >= -1 &&
          rect.right <= viewport.width + 1 &&
          rect.bottom <= viewport.height + 1,
        hit: hit !== null && (hit === element || element.contains(hit)),
      });
    }
    const clipped: string[] = [];
    for (const element of [root, ...root.querySelectorAll<HTMLElement>("*")]) {
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 2 || rect.height <= 2) continue;
      const clipsX = ["hidden", "clip", "auto", "scroll"].includes(style.overflowX);
      const clipsY = ["hidden", "clip", "auto", "scroll"].includes(style.overflowY);
      const cutX = clipsX && element.scrollWidth > element.clientWidth + 1;
      const cutY = clipsY && element.scrollHeight > element.clientHeight + 1;
      if (cutX || cutY) {
        clipped.push(
          `${element.tagName.toLowerCase()}[${element.getAttribute("data-testid") ?? ""}]:${(element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40)} (${element.scrollWidth}/${element.clientWidth} x ${element.scrollHeight}/${element.clientHeight})`,
        );
      }
    }
    const secondaryRows: {
      labels: string[];
      filled: number;
      width: number;
    }[] = [];
    const secondary = root.querySelector<HTMLElement>('[data-testid="result-secondary"]');
    if (secondary !== null) {
      const style = getComputedStyle(secondary);
      const columnGap = Number.parseFloat(style.columnGap) || 0;
      const sr = secondary.getBoundingClientRect();
      const width =
        sr.width -
        (Number.parseFloat(style.paddingLeft) || 0) -
        (Number.parseFloat(style.paddingRight) || 0) -
        (Number.parseFloat(style.borderLeftWidth) || 0) -
        (Number.parseFloat(style.borderRightWidth) || 0);
      const rows = new Map<number, HTMLElement[]>();
      for (const child of secondary.children) {
        if (!(child instanceof HTMLElement)) continue;
        const rect = child.getBoundingClientRect();
        if (rect.width <= 2 || rect.height <= 2) continue;
        const top = rect.top;
        const existing = [...rows.keys()].find((key) => Math.abs(key - top) <= 1);
        if (existing === undefined) rows.set(top, [child]);
        else rows.get(existing)!.push(child);
      }
      for (const elements of rows.values()) {
        const widths = elements.map((element) => element.getBoundingClientRect().width);
        secondaryRows.push({
          labels: elements.map(
            (element) =>
              (element.textContent ?? "").trim() || element.getAttribute("data-testid") || "",
          ),
          filled: widths.reduce((sum, value) => sum + value, 0) + columnGap * (elements.length - 1),
          width,
        });
      }
    }
    return {
      card: { x: rr.x, y: rr.y, right: rr.right, bottom: rr.bottom },
      actions,
      clipped,
      secondaryRows,
      doc: {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        overflowY: document.documentElement.scrollHeight - window.innerHeight,
        scrollY: window.scrollY,
      },
      viewport,
    };
  }, testId);
}

export function expectResultFits(metrics: ResultMetrics, label: string): void {
  expect(metrics.card.x, `${label}: left`).toBeGreaterThanOrEqual(-1);
  expect(metrics.card.y, `${label}: top`).toBeGreaterThanOrEqual(-1);
  expect(metrics.card.right, `${label}: right`).toBeLessThanOrEqual(metrics.viewport.width + 1);
  expect(metrics.card.bottom, `${label}: bottom`).toBeLessThanOrEqual(metrics.viewport.height + 1);
  expect(metrics.clipped, `${label}: clipped text`).toEqual([]);
  for (const row of metrics.secondaryRows) {
    expect(
      Math.abs(row.filled - row.width),
      `${label}: secondary row ${row.labels.join(" | ")} ends with empty space (${row.filled} of ${row.width})`,
    ).toBeLessThanOrEqual(1.5);
  }
  expect(metrics.doc.overflowX, `${label}: horizontal scroll`).toBeLessThanOrEqual(0);
  expect(metrics.doc.overflowY, `${label}: vertical scroll`).toBeLessThanOrEqual(0);
  expect(metrics.doc.scrollY, `${label}: scroll position`).toBe(0);
  expect(metrics.actions.length, `${label}: actions`).toBeGreaterThan(0);
  for (const action of metrics.actions) {
    expect(action.inViewport, `${label}: ${action.text} inside viewport`).toBe(true);
    expect(action.hit, `${label}: ${action.text} hit-testable`).toBe(true);
    expect(action.width, `${label}: ${action.text} width`).toBeGreaterThanOrEqual(43.5);
    expect(action.height, `${label}: ${action.text} height`).toBeGreaterThanOrEqual(43.5);
  }
}
